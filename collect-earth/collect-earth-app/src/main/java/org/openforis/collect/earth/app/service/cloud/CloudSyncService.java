package org.openforis.collect.earth.app.service.cloud;

import java.io.File;
import java.io.IOException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Date;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ThreadFactory;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.locks.ReentrantLock;

import org.apache.commons.lang3.StringUtils;
import org.openforis.collect.earth.app.service.EarthSurveyService;
import org.openforis.collect.earth.app.service.LocalPropertiesService;
import org.openforis.collect.earth.app.service.LocalPropertiesService.CloudBinding;
import org.openforis.collect.earth.app.service.cloud.CloudApiClient.BatchResult;
import org.openforis.collect.earth.app.service.cloud.CloudApiClient.CloudApiException;
import org.openforis.collect.earth.app.service.cloud.CloudRecordSerializer.RecordEnvelope;
import org.openforis.collect.earth.app.service.cloud.CloudSyncQueueDao.QueueItem;
import org.openforis.collect.earth.app.service.cloud.CloudSyncQueueDao.QueueStatus;
import org.openforis.collect.earth.app.service.SurveyGuide;
import org.openforis.collect.earth.app.service.notices.Notice;
import org.openforis.collect.earth.app.service.notices.NoticeService;
import org.openforis.collect.earth.app.view.Messages;
import org.openforis.collect.model.CollectRecord;
import org.openforis.collect.model.CollectRecordSummary;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.ApplicationListener;
import org.springframework.context.event.ContextRefreshedEvent;
import org.springframework.stereotype.Component;

/**
 * Background coordinator that keeps the local Collect Earth database in sync with
 * the cloud project of the project open. When it is a cloud project it listens for locally saved records
 * (enqueuing them for upload), drains the durable {@link CloudSyncQueueDao} on a
 * fixed schedule with exponential backoff, and periodically reconciles against the
 * local database to catch records that were saved while sync was off or the
 * listener missed. Only the items of the project open (its survey and its cloud project) are sent, with its server's
 * sign-in; the other projects' wait until they are opened. Signed out of the server, it sends nothing and the records
 * keep queueing. All work happens on a single daemon thread and never surfaces
 * errors to the UI: an offline period simply retries later.
 *
 * @author Alfonso Sanchez-Paus Diaz
 */
@Component
public class CloudSyncService implements ApplicationListener<ContextRefreshedEvent> {

	private static final int BATCH_SIZE = 50;
	private static final long SYNC_INTERVAL_SECONDS = 30;
	private static final long RECONCILE_INTERVAL_MINUTES = 10;
	/** A record just saved is sent this long after, together with any saved meanwhile */
	private static final long PUSH_DELAY_SECONDS = 3;
	private static final long BASE_BACKOFF_MS = 30_000L;
	private static final long MAX_BACKOFF_MS = 3_600_000L; // 1 hour

	private static final String STATUS_STORED = "stored";
	private static final String STATUS_STALE = "stale";
	private static final String STATUS_CONFLICT = "conflict";
	/** The notice's kind: the pages read app info again once it is answered, and so ask for the login */
	public static final String SIGNED_OUT_NOTICE = "cloudSignedOut";

	private final Logger logger = LoggerFactory.getLogger(CloudSyncService.class);

	@Autowired
	private EarthSurveyService earthSurveyService;
	@Autowired
	private LocalPropertiesService localPropertiesService;
	@Autowired
	private CloudSyncQueueDao queueDao;
	@Autowired
	private CloudRecordSerializer serializer;
	@Autowired
	private CloudApiClient apiClient;
	@Autowired(required = false)
	private NoticeService notices;
	@Autowired(required = false)
	private CloudCoordinatorSettings coordinatorSettings;
	/** The survey's guide, which the coordinator sets on the dashboard */
	@Autowired(required = false)
	private SurveyGuide surveyGuide;
	/** Taken when the cycle runs: it needs CloudService, which needs this service */
	@Autowired
	private ObjectProvider<TrainingPlotFiles> trainingPlotFiles;

	private final AtomicBoolean started = new AtomicBoolean(false);
	private final ReentrantLock syncLock = new ReentrantLock();
	private final AtomicBoolean pushScheduled = new AtomicBoolean(false);
	private volatile boolean offlineLogged = false;
	/** Whether the last attempt reached the server: null before the first one */
	private volatile Boolean online = null;
	/** The cloud project's name and the account's role were asked for (once a start: CloudService.describe) */
	private volatile boolean projectRefreshed = false;
	/** surveyUri whose definition has been successfully uploaded; null until the first success. */
	private volatile String uploadedSurveyUri = null;
	private ScheduledExecutorService executor;
	/** A cloud project is joined or switched to with a restart, so this is when its first reconcile starts from */
	private final Date startedOn = new Date();
	/**
	 * The server and the cloud project of the project open when the sync started. Opening another project applies its
	 * settings at once, and the cloud project of the settings with them (LocalPropertiesService.getCloudProjectId reads it
	 * from the project folder's binding), while the survey loaded stays the one of before until the restart: the last
	 * saves, written at the shutdown, are queued and sent for the project they were made in, not for the one opened.
	 * Null before the start (and in tests), when the settings' are used.
	 */
	private volatile String startedServer;
	private volatile String startedProjectId;

	/**
	 * What {@link #sendNow} left: the records still to be sent (not tried yet, or that did not reach the server: offline,
	 * signed out) and those the server refused with an error or that could not be prepared, which sending again does not
	 * change and which are not waited for.
	 */
	public static final class Unsent {
		static final Unsent NONE = new Unsent(0, 0);
		private final int toSend;
		private final int refused;

		public Unsent(int toSend, int refused) {
			this.toSend = toSend;
			this.refused = refused;
		}

		/** Not sent, and could be once the server is reached */
		public int getToSend() {
			return toSend;
		}

		/** Refused by the server, or not readable here: sending again changes nothing */
		public int getRefused() {
			return refused;
		}
	}

	/** What one batch did, for {@link #sendNow} */
	private static final class Round {
		/** The keys taken (whatever became of them) */
		final Set<String> taken = new HashSet<>();
		/** Refused by the server with an error, or not prepared */
		final Set<String> refused = new HashSet<>();
		/** The batch did not reach the server, or was refused whole */
		boolean unreachable;
	}

	@Override
	public void onApplicationEvent(ContextRefreshedEvent event) {
		if (!localPropertiesService.isCloudSyncEnabled()) {
			return;
		}
		if (!started.compareAndSet(false, true)) {
			return; // context can be refreshed more than once; only start once
		}
		startedServer = LocalPropertiesService.normalizeServer(localPropertiesService.getCloudSyncUrl());
		startedProjectId = StringUtils.trimToEmpty(localPropertiesService.getCloudProjectId());
		earthSurveyService.addRecordSavedListener((recordKeyCsv, record) -> {
			try {
				queueDao.enqueue(recordKeyCsv, surveyUri(), cloudProjectId(), localPropertiesService.getOperator(),
						record.getModifiedDate(), false);
				pushSoon();
			} catch (Exception e) {
				// the listener contract forbids throwing: a missed enqueue is caught by reconcile()
				logger.warn("Failed to enqueue record {} for cloud sync: {}", recordKeyCsv, e.getMessage());
			}
		});

		executor = Executors.newSingleThreadScheduledExecutor(new ThreadFactory() {
			@Override
			public Thread newThread(Runnable r) {
				Thread thread = new Thread(r, "CollectEarth-cloud-sync");
				thread.setDaemon(true);
				return thread;
			}
		});
		executor.scheduleWithFixedDelay(this::syncCycle, SYNC_INTERVAL_SECONDS, SYNC_INTERVAL_SECONDS,
				TimeUnit.SECONDS);
		executor.scheduleWithFixedDelay(this::reconcile, RECONCILE_INTERVAL_MINUTES, RECONCILE_INTERVAL_MINUTES,
				TimeUnit.MINUTES);
		logger.info("Cloud sync started for project {}", startedProjectId);
	}

	/** The cloud project whose records are queued and sent: the one open at the start ({@link #startedProjectId}) */
	private String cloudProjectId() {
		String started = startedProjectId;
		return started != null ? started : localPropertiesService.getCloudProjectId();
	}

	/**
	 * Whether another project was opened since the start (its settings applied, the restart to come): the project of
	 * the settings is no longer the one the survey loaded and the records queued are of.
	 */
	boolean projectChanged() {
		String started = startedProjectId;
		return started != null && (!started.equals(StringUtils.trimToEmpty(localPropertiesService.getCloudProjectId()))
				|| !StringUtils.equals(startedServer, LocalPropertiesService.normalizeServer(localPropertiesService.getCloudSyncUrl())));
	}

	/** The token of the server of the project the sync started for */
	private String token() {
		return projectChanged() ? localPropertiesService.getCloudToken(startedServer) : localPropertiesService.getCloudSyncToken();
	}

	/** The server of the project the sync started for */
	private String server() {
		return projectChanged() ? startedServer : LocalPropertiesService.normalizeServer(localPropertiesService.getCloudSyncUrl());
	}

	/**
	 * The other accounts that signed in to the server on this computer: their records not sent wait for their own sign-in,
	 * as the server stores what a sign-in sends under its username (docs/plans/2026-12-14-several-people-one-computer.md).
	 * None while nobody is signed in (nothing is sent then).
	 */
	List<String> others() {
		String server = server();
		String account = localPropertiesService.getCloudAccount(server);
		if (account == null) {
			return Collections.emptyList();
		}
		List<String> others = new ArrayList<>(localPropertiesService.getKnownCloudAccounts(server));
		others.remove(account);
		return others;
	}

	/** A sync in a few seconds, once for the records saved meanwhile: the form shows them sent soon after the save. */
	private void pushSoon() {
		ScheduledExecutorService local = executor;
		if (local != null && !local.isShutdown() && pushScheduled.compareAndSet(false, true)) {
			local.schedule(() -> {
				pushScheduled.set(false);
				syncCycle();
			}, PUSH_DELAY_SECONDS, TimeUnit.SECONDS);
		}
	}

	/** Uploads a bounded batch of due queue items. Safe to call concurrently: overlapping runs are skipped. */
	void syncCycle() {
		if (!syncLock.tryLock()) {
			return; // another run (scheduled or manual) is already in progress
		}
		try {
			if (earthSurveyService.getCollectSurvey() == null || StringUtils.isBlank(token())) {
				return; // no survey loaded yet, or signed out of the server: the records wait in the queue
			}
			if (projectChanged()) {
				// Another project opened, the restart to come: only the records of this one are sent, to its project (the
				// survey, the coordinator's settings and the trainings of the settings are the other project's)
				sendDue(new Date(), Collections.emptySet());
				return;
			}
			// The server needs the survey definition (idml) to decode records and build
			// exports. Upload it once per survey, retried every cycle until it succeeds.
			ensureSurveyUploaded();
			refreshProject();
			if (coordinatorSettings != null) {
				coordinatorSettings.checkIfDue(System.currentTimeMillis()); // the coordinator may have changed them on the dashboard
			}
			if (surveyGuide != null && surveyGuide.checkIfDue(System.currentTimeMillis(), apiClient::getSurveyGuide)) {
				// set, changed or taken away on the dashboard: the pages show its button (or not) from now on
				logger.info("The survey guide of the cloud project changed"); //$NON-NLS-1$
				if (notices != null) {
					notices.post(new Notice("surveyGuide", Notice.INFO, Messages.getString("CollectEarthWindow.70"), //$NON-NLS-1$ //$NON-NLS-2$
							Messages.getString(surveyGuide.exists() ? "SurveyGuide.set" : "SurveyGuide.removed"))); //$NON-NLS-1$ //$NON-NLS-2$
				}
			}
			TrainingPlotFiles training = trainingPlotFiles == null ? null : trainingPlotFiles.getIfAvailable();
			if (training != null) {
				training.checkIfDue(System.currentTimeMillis()); // a training started or finished on the dashboard
			}

			sendDue(new Date(), Collections.emptySet());
		} catch (Exception e) {
			logger.warn("Unexpected error during cloud sync cycle: {}", e.getMessage());
		} finally {
			syncLock.unlock();
		}
	}

	/**
	 * Sends a batch of the items due by then (PENDING, or FAILED with a next attempt before it), but those of
	 * {@code skip} (tried already by {@link #sendNow}). The caller holds the lock.
	 */
	private Round sendDue(Date dueBy, Set<String> skip) {
		Date now = new Date();
		Round round = new Round();
		List<QueueItem> due = new ArrayList<>();
		for (QueueItem item : queueDao.takeDue(BATCH_SIZE + skip.size(), dueBy, surveyUri(), cloudProjectId(), others())) {
			if (due.size() < BATCH_SIZE && !skip.contains(item.getRecordKey())) {
				due.add(item);
			}
		}
		if (due.isEmpty()) {
			return round;
		}
		List<RecordEnvelope> envelopes = new ArrayList<>();
		List<QueueItem> batched = new ArrayList<>();
		for (QueueItem item : due) {
			round.taken.add(item.getRecordKey());
			RecordEnvelope envelope;
			try {
				envelope = buildEnvelope(item);
			} catch (Exception e) {
				// a record that cannot be loaded/serialized must not stall the rest
				// of the queue: back it off individually and carry on
				logger.warn("Could not prepare record {} for cloud sync: {}", item.getRecordKey(), e.getMessage());
				queueDao.markFailed(item, e.getMessage(), nextAttempt(now, item.getAttempts()));
				round.refused.add(item.getRecordKey());
				continue;
			}
			if (envelope == null) {
				continue; // record disappeared locally; already marked synced
			}
			envelopes.add(envelope);
			batched.add(item);
		}
		if (!envelopes.isEmpty()) {
			uploadAndApply(envelopes, batched, round);
		}
		return round;
	}

	/**
	 * Sends now, on the caller's thread, every record of the project open not sent yet, whatever their backoff, for at
	 * most {@code timeoutMs} (a batch already under way is let finish): before a changed survey is taken
	 * (SurveyUpdateService, CloudService), as the records must reach the server in the shape of the survey they were
	 * made with. Each record is tried once; it stops at a batch that does not reach the server (offline, signed out).
	 *
	 * @return how many are still to be sent, and how many the server refused with an error (or could not be prepared),
	 *         which sending again does not change (none when no survey is loaded: nothing could be sent anyway)
	 */
	public Unsent sendNow(long timeoutMs) {
		if (earthSurveyService.getCollectSurvey() == null) {
			return Unsent.NONE;
		}
		String surveyUri = surveyUri();
		String cloudProjectId = cloudProjectId();
		long deadline = System.currentTimeMillis() + timeoutMs;
		Set<String> tried = new HashSet<>();
		Set<String> refused = new HashSet<>();
		boolean locked = false;
		try {
			locked = syncLock.tryLock(timeoutMs, TimeUnit.MILLISECONDS);
			int left = queueDao.countToSend(surveyUri, cloudProjectId);
			if (!locked || left == 0 || StringUtils.isBlank(token())) {
				return new Unsent(left, 0);
			}
			if (!projectChanged()) {
				ensureSurveyUploaded();
			}
			// Due by after the longest backoff: everything not sent goes now
			Date dueBy = new Date(System.currentTimeMillis() + MAX_BACKOFF_MS + 60_000L);
			while (System.currentTimeMillis() < deadline) {
				Round round = sendDue(dueBy, tried);
				if (round.taken.isEmpty()) {
					break;
				}
				tried.addAll(round.taken);
				refused.addAll(round.refused);
				if (round.unreachable) {
					break;
				}
			}
			return unsent(surveyUri, cloudProjectId, refused);
		} catch (InterruptedException e) {
			Thread.currentThread().interrupt();
			return unsent(surveyUri, cloudProjectId, refused);
		} catch (RuntimeException e) {
			logger.warn("The records could not be sent now: {}", e.getMessage());
			return unsent(surveyUri, cloudProjectId, refused);
		} finally {
			if (locked) {
				syncLock.unlock();
			}
		}
	}

	/** The records left, those refused (still failed: not saved again meanwhile) told apart */
	private Unsent unsent(String surveyUri, String cloudProjectId, Set<String> refused) {
		int toSend = queueDao.countToSend(surveyUri, cloudProjectId);
		int stuck = 0;
		for (String recordKey : refused) {
			if (CloudSyncQueueDao.STATUS_FAILED.equals(queueDao.getRecordStatus(recordKey, surveyUri, cloudProjectId))) {
				stuck++;
			}
		}
		return new Unsent(Math.max(0, toSend - stuck), Math.min(stuck, toSend));
	}

	private RecordEnvelope buildEnvelope(QueueItem item) throws IOException {
		if (item.isDeleted()) {
			return CloudRecordSerializer.tombstone(item.getRecordKey(), item.getSurveyUri(), item.getOperator(),
					item.getLocalModifiedOn());
		}
		// The item is the loaded survey's (takeDue): a record that is not there was deleted
		CollectRecord record = earthSurveyService.loadRecord(item.getRecordKey().split(","));
		if (record == null) {
			// record was deleted since it was enqueued: nothing left to upload
			queueDao.markSynced(item, new Date());
			return null;
		}
		return serializer.serialize(record, item.getRecordKey(), item.getSurveyUri());
	}

	private void uploadAndApply(List<RecordEnvelope> envelopes, List<QueueItem> batched, Round round) {
		Date now = new Date();
		try {
			// Another project opened since the start: these go to the project they were made in, not the settings' one
			List<BatchResult> results = projectChanged()
					? apiClient.uploadRecordsBatch(new CloudApiClient.Destination(startedServer, startedProjectId, token()), envelopes)
					: apiClient.uploadRecordsBatch(envelopes);
			offlineLogged = false;
			online = true;
			Map<String, BatchResult> byKey = new HashMap<>();
			for (BatchResult result : results) {
				byKey.put(result.getRecordKey(), result);
			}
			for (QueueItem item : batched) {
				BatchResult result = byKey.get(item.getRecordKey());
				if (result == null) {
					// server said nothing about this record: retry it next cycle with backoff
					queueDao.markFailed(item, "No result returned by server", nextAttempt(now, item.getAttempts()));
					continue;
				}
				if (!applyResult(item, result, now)) {
					round.refused.add(item.getRecordKey());
				}
			}
		} catch (IOException e) {
			round.unreachable = true;
			// An HTTP answer is the server reached; anything else (no network, no such host, a timeout) is not
			online = e instanceof CloudApiException;
			if (isSignInRefused(e) && !projectChanged()) {
				signedOut();
			}
			// whole-batch failure, almost always the network being offline
			if (!offlineLogged) {
				logger.info("Cloud sync is offline, records will be retried: {}", e.getMessage());
				offlineLogged = true;
			} else {
				logger.debug("Cloud sync still offline: {}", e.getMessage());
			}
			for (QueueItem item : batched) {
				queueDao.markFailed(item, e.getMessage(), nextAttempt(now, item.getAttempts()));
			}
		}
	}

	/** @return false when the server refused the record with an error (sending it again would not change that) */
	private boolean applyResult(QueueItem item, BatchResult result, Date now) {
		String status = result.getStatus() == null ? "" : result.getStatus();
		if (STATUS_STORED.equalsIgnoreCase(status)) {
			queueDao.markSynced(item, now);
		} else if (STATUS_STALE.equalsIgnoreCase(status)) {
			// The server kept a newer save (the person's other computer): this edit is not there, so it must not count as
			// sent, which would let CloudOwnRecordsFetcher replace it with the server's copy
			queueDao.markConflict(item, result.getReason() != null ? result.getReason() : "The server has a newer save of this record"); //$NON-NLS-1$
			// That newer save is the person's own, of their other computer: it is brought here now (CloudOwnRecordsFetcher)
			Runnable listener = conflictListener;
			if (listener != null) {
				listener.run();
			}
		} else if (STATUS_CONFLICT.equalsIgnoreCase(status)) {
			queueDao.markConflict(item, result.getReason());
		} else {
			queueDao.markFailed(item, result.getReason(), nextAttempt(now, item.getAttempts()));
			return false;
		}
		return true;
	}

	/**
	 * Uploads the loaded survey's IDML definition to the cloud project, once per survey.
	 * Idempotent on the server (PUT); retried on later cycles until the first success, so
	 * an offline start still uploads as soon as connectivity returns. A survey change
	 * (different URI) triggers a fresh upload.
	 */
	private void ensureSurveyUploaded() {
		String surveyUri = surveyUri();
		if (surveyUri.equals(uploadedSurveyUri)) {
			return; // already uploaded for the current survey
		}
		String idmlPath = localPropertiesService.getImdFile();
		if (idmlPath == null) {
			return;
		}
		File idmlFile = new File(idmlPath);
		if (!idmlFile.exists()) {
			logger.debug("Survey definition file not found, skipping cloud upload: {}", idmlPath);
			return;
		}
		try {
			apiClient.uploadSurveyDefinition(idmlFile, surveyUri);
			uploadedSurveyUri = surveyUri;
			logger.info("Uploaded survey definition {} to cloud project {}", surveyUri,
					localPropertiesService.getCloudProjectId());
		} catch (IOException e) {
			String message = e.getMessage() == null ? "" : e.getMessage();
			int status = e instanceof CloudApiException ? ((CloudApiException) e).getStatus() : 0;
			if (status == 401) {
				signedOut(); // uploaded once logged in again
			} else if (status == 403) {
				// This token may not upload the survey (e.g. an operator in a project whose
				// coordinator already published the CEP). That is expected: mark done so we
				// stop retrying every cycle. Record sync is unaffected.
				uploadedSurveyUri = surveyUri;
				logger.debug("Survey upload not permitted for this token; assuming the coordinator manages the survey");
			} else {
				// offline or transient error: leave uploadedSurveyUri unset so the next cycle retries
				logger.debug("Survey definition upload deferred, will retry: {}", message);
			}
		}
	}

	/**
	 * Once a start, as soon as the server answers: the cloud project's name (none for one moved from the single cloud
	 * project of before), the account's role in it and whether it is the server's administrator, which a coordinator
	 * may have changed since.
	 */
	void refreshProject() {
		CloudBinding binding = localPropertiesService.getCloudBinding();
		if (projectRefreshed || binding == null) {
			return;
		}
		if (CloudService.describe(apiClient, binding, localPropertiesService.getCloudSyncToken())) {
			projectRefreshed = true;
			// Only what was asked, on the binding as it is now: the copy read before the server answered is not saved
			// whole, as it would undo what was saved meanwhile (the survey's revision, SurveyUpdateService)
			localPropertiesService.updateCloudBinding(new File(binding.folder), stored -> {
				stored.projectName = binding.projectName;
				stored.role = binding.role;
				stored.serverAdmin = binding.serverAdmin;
			});
		}
	}

	/** Scans the local database for records saved since the last watermark and enqueues any that were missed. */
	void reconcile() {
		try {
			if (earthSurveyService.getCollectSurvey() == null) {
				return; // survey not loaded yet
			}
			String surveyUri = surveyUri();
			String cloudProjectId = cloudProjectId();
			Date watermark = queueDao.getReconciliationWatermark(surveyUri, cloudProjectId);
			if (watermark == null) {
				// Not the records from before: sending those is CloudRecordsSender's offer, which the person may have declined
				watermark = startedOn;
			}
			// Taken before the scan: a record saved during it is found by the next one (enqueue skips a version already sent)
			Date scanStarted = new Date();
			List<CollectRecordSummary> summaries = earthSurveyService.getRecordSummariesSavedSince(watermark);
			for (CollectRecordSummary summary : summaries) {
				String recordKey = String.join(",", summary.getRootEntityKeyValues());
				queueDao.enqueue(recordKey, surveyUri, cloudProjectId, localPropertiesService.getOperator(),
						summary.getModifiedDate(), false);
			}
			queueDao.setReconciliationWatermark(surveyUri, cloudProjectId, scanStarted);
		} catch (Exception e) {
			logger.debug("Cloud sync reconciliation skipped: {}", e.getMessage());
		}
	}

	/** Requests an immediate sync run on the background thread. No-op if sync is not running. */
	public void syncNowAsync() {
		ScheduledExecutorService local = executor;
		if (local != null && !local.isShutdown()) {
			local.submit(this::syncCycle);
		}
	}

	/** The queue status of the project open, or an empty snapshot when cloud sync is not running. */
	public QueueStatus getStatusSnapshot() {
		if (!started.get() || earthSurveyService.getCollectSurvey() == null) {
			return new QueueStatus(0, 0, 0, null, null);
		}
		return queueDao.getStatus(surveyUri(), cloudProjectId(), others());
	}

	/**
	 * The records not sent of the projects of a server, by the account that saved them, of the accounts that signed in
	 * there on this computer: what signing out leaves for each one (a name that is no account is the person's own).
	 */
	public Map<String, Integer> unsentByAccount(String server) {
		String url = LocalPropertiesService.normalizeServer(server);
		List<String> projectIds = new ArrayList<>();
		for (LocalPropertiesService.CloudBinding binding : localPropertiesService.getCloudBindings()) {
			if (url.equals(LocalPropertiesService.normalizeServer(binding.server)) && StringUtils.isNotBlank(binding.projectId)) {
				projectIds.add(binding.projectId);
			}
		}
		List<String> known = localPropertiesService.getKnownCloudAccounts(url);
		String account = localPropertiesService.getCloudAccount(url);
		Map<String, Integer> byAccount = new LinkedHashMap<>();
		queueDao.countUnsentByOperator(projectIds).forEach((operator, count) -> {
			String whose = known.contains(operator) ? operator : StringUtils.defaultString(account, operator);
			byAccount.merge(whose, count, Integer::sum);
		});
		return byAccount;
	}

	/** The records of the project open that wait for another account's sign-in, by account (none when nobody is signed in) */
	public Map<String, Integer> waitingForOthers() {
		Map<String, Integer> waiting = new LinkedHashMap<>();
		if (!started.get() || earthSurveyService.getCollectSurvey() == null) {
			return waiting;
		}
		List<String> others = others();
		queueDao.countUnsentByOperator(Collections.singletonList(cloudProjectId())).forEach((operator, count) -> {
			if (others.contains(operator)) {
				waiting.put(operator, count);
			}
		});
		return waiting;
	}

	/** Whether the last attempt reached the server: null when there was none since the start. */
	public Boolean isOnline() {
		return online;
	}

	/** The records of a cloud project, of any survey, not sent yet. */
	public int unsentCount(String cloudProjectId) {
		return queueDao.countUnsent(cloudProjectId);
	}

	/**
	 * The records of a cloud project, of any survey, still to be sent (pending, or failed and retried): not those in
	 * conflict, which the server keeps a newer save of.
	 */
	public int toSendCount(String cloudProjectId) {
		return queueDao.countToSend(cloudProjectId);
	}

	/**
	 * Where a record of the project open is: "sent" (the server has it), "pending", "failed" (it is retried, or in
	 * conflict: {@link #inConflict}), or "local" when it is not in the queue.
	 */
	public String recordState(String recordKey) {
		if (earthSurveyService.getCollectSurvey() == null) {
			return "local";
		}
		if (earthSurveyService.hasUnsavedChanges(recordKey)) {
			return "pending"; // saved by the form, written (and queued) a moment later by the deferred save
		}
		String status = queueDao.getRecordStatus(recordKey, surveyUri(), cloudProjectId());
		if (CloudSyncQueueDao.STATUS_SYNCED.equals(status)) {
			return "sent";
		} else if (CloudSyncQueueDao.STATUS_PENDING.equals(status)) {
			return "pending";
		} else if (status != null) {
			return "failed";
		}
		return "local";
	}

	/** Whether a record of the project open waits for another account's sign-in: another person saved it here */
	public boolean waitsForOther(String recordKey) {
		if (earthSurveyService.getCollectSurvey() == null) {
			return false;
		}
		String operator = queueDao.getRecordOperator(recordKey, surveyUri(), cloudProjectId());
		return operator != null && others().contains(operator);
	}

	/** Told when the server refused a save for a newer one it keeps (never blocks: it only schedules) */
	private volatile Runnable conflictListener;

	public void setConflictListener(Runnable conflictListener) {
		this.conflictListener = conflictListener;
	}

	/** In conflict: the server keeps a newer save, and the record is not sent again unless saved again */
	public boolean inConflict(String recordKey) {
		return earthSurveyService.getCollectSurvey() != null
				&& CloudSyncQueueDao.STATUS_CONFLICT.equals(queueDao.getRecordStatus(recordKey, surveyUri(), cloudProjectId()));
	}

	/**
	 * The newer save the server kept is on this computer now (CloudOwnRecordsFetcher brought it): the conflict is over,
	 * and the plot counts as sent.
	 */
	public void settleConflict(String recordKey) {
		if (earthSurveyService.getCollectSurvey() != null) {
			queueDao.settleConflict(recordKey, surveyUri(), cloudProjectId(), new Date());
		}
	}

	/** Runs one final sync then stops the background thread. Safe to call even if sync never started. */
	public void shutdownAndFlush(long timeoutMs) {
		ScheduledExecutorService local = executor;
		if (local == null) {
			return;
		}
		try {
			local.submit(this::syncCycle);
			local.shutdown();
			local.awaitTermination(timeoutMs, TimeUnit.MILLISECONDS);
		} catch (InterruptedException e) {
			Thread.currentThread().interrupt();
		} catch (Exception e) {
			logger.debug("Error during cloud sync shutdown: {}", e.getMessage());
		}
	}

	/** The server no longer takes the token: unknown, unused for months, or signed out by a coordinator (HTTP 401). */
	static boolean isSignInRefused(IOException e) {
		String message = e.getMessage();
		return message != null && message.contains("HTTP 401");
	}

	/**
	 * The token is forgotten, so the pages ask for the login again (AppInfoController's cloudLoginNeeded), and the
	 * person is told why. The records stay in the queue and are sent once they have logged in.
	 */
	void signedOut() {
		if (StringUtils.isBlank(localPropertiesService.getCloudSyncToken())) {
			return;
		}
		logger.info("Cloud sync: the server no longer accepts this sign-in; asking for the login again");
		localPropertiesService.saveCloudSyncToken("");
		if (notices != null && !notices.hasPending(SIGNED_OUT_NOTICE)) {
			notices.post(new Notice(SIGNED_OUT_NOTICE, Notice.WARNING, Messages.getString("CloudSync.signedOut.title"),
					Messages.getString("CloudSync.signedOut.message")));
		}
	}

	private Date nextAttempt(Date now, int attempts) {
		long delayMs = BASE_BACKOFF_MS;
		for (int i = 0; i < attempts && delayMs < MAX_BACKOFF_MS; i++) {
			delayMs *= 2;
		}
		return new Date(now.getTime() + Math.min(delayMs, MAX_BACKOFF_MS));
	}

	private String surveyUri() {
		return earthSurveyService.getCollectSurvey().getUri();
	}
}
