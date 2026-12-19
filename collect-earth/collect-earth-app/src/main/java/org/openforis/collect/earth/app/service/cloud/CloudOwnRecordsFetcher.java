package org.openforis.collect.earth.app.service.cloud;

import java.io.File;
import java.text.MessageFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.function.IntPredicate;

import org.apache.commons.io.FileUtils;
import org.apache.commons.io.IOUtils;
import org.openforis.collect.earth.app.desktop.EarthApp;
import org.openforis.collect.earth.app.service.DataImportExportService;
import org.openforis.collect.earth.app.service.EarthSurveyService;
import org.openforis.collect.earth.app.service.LocalPropertiesService;
import org.openforis.collect.earth.app.service.LocalPropertiesService.EarthProperty;
import org.openforis.collect.earth.app.service.cloud.CloudApiClient.OwnRecords;
import org.openforis.collect.earth.app.service.cloud.CloudApiClient.OwnRecordsOnServer;
import org.openforis.collect.earth.app.service.notices.Notice;
import org.openforis.collect.earth.app.service.notices.NoticeService;
import org.openforis.collect.earth.app.view.Messages;
import org.openforis.collect.io.data.DataImportSummary;
import org.openforis.collect.io.data.DataImportSummaryItem;
import org.openforis.collect.model.CollectRecordSummary;
import org.openforis.collect.io.data.XMLDataImportProcess;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.ApplicationListener;
import org.springframework.context.event.ContextRefreshedEvent;
import org.springframework.stereotype.Component;

/**
 * Brings the account's own records of the cloud project to this computer: someone whose earlier work reached the cloud
 * another way (an office's database brought in from its backup, a coordinator giving them a typed name's plots,
 * another computer) finds their plots on this one as they left them, instead of empty forms they would do again
 * (docs/plans/2026-11-15-workflow-review.md). At the first start after joining or opening the project; then, at each
 * start, every two minutes while it runs and when the person asks to synchronize now, when the server has records of the account this computer has none of, or
 * newer saves of some (one small request: their keys and when each was saved), those records only.
 * <p>
 * Plots this computer has no record of are added; one it has is replaced only by a newer save of the person's (made on
 * their other computer), and never while it has changes here not sent yet; a record here under another name is never
 * replaced (a colleague's, on a computer several people collected on). The records brought are not sent back as new
 * work. A failure keeps the request for the next start.
 * <p>
 * One person on two computers (the office's by day, their own in the evening), with the same answer:
 * <ul>
 * <li>a save of this computer the server refused because it keeps a newer one of the person's (the plot was saved here,
 * not sent, then saved again on the other computer) is replaced by that newer save, and its conflict is over: the
 * person's latest work is on both computers, and nothing stays "failed";</li>
 * <li>a plot the person deleted on the other computer is taken off this one too, unless it was saved here since;</li>
 * <li>the server's clock is compared with this computer's: saves are ordered by their times, so a clock that is minutes
 * off is said once per start.</li>
 * </ul>
 */
@Component
public class CloudOwnRecordsFetcher implements ApplicationListener<ContextRefreshedEvent> {

	/** The notice's kind */
	public static final String NOTICE = "cloudOwnRecords";
	/** How long the start may take to load the survey before the records are brought */
	private static final long SURVEY_WAIT_MS = 120_000;

	private final Logger logger = LoggerFactory.getLogger(CloudOwnRecordsFetcher.class);

	private final LocalPropertiesService properties;
	private final CloudApiClient api;
	private final DataImportExportService data;
	private final EarthSurveyService surveys;
	private final NoticeService notices;
	private final Runnable reload;

	@Autowired
	public CloudOwnRecordsFetcher(LocalPropertiesService properties, CloudApiClient api, DataImportExportService data, EarthSurveyService surveys,
			@Autowired(required = false) NoticeService notices) {
		this(properties, api, data, surveys, notices, EarthApp::reloadPlots);
	}

	/** Whether a plot has changes here not sent yet (absent in some tests) */
	private CloudSyncService sync;

	@Autowired(required = false)
	public void setSync(CloudSyncService sync) {
		this.sync = sync;
		// A save the server refused for a newer one of the person's: that newer one is brought at once, not at the next
		// check, so the plot is not left "failed" for minutes
		sync.setConflictListener(this::checkSoon);
	}

	private volatile ScheduledExecutorService executor;

	/**
	 * A check in a few seconds, not at the next one in up to ten minutes: after a save was refused for a newer one, and
	 * when the person asks to synchronize now. Nothing before the start, nor in a local project.
	 */
	public void checkSoon() {
		ScheduledExecutorService running = executor;
		if (running != null && !running.isShutdown()) {
			running.schedule(this::check, CHECK_SOON_SECONDS, TimeUnit.SECONDS);
		}
	}

	static final long CHECK_SOON_SECONDS = 2;

	/**
	 * Whether the record here with that id is the person's (their username, or a name typed here before the join): a
	 * colleague's copy of a plot, on a computer several people collected on, is never replaced by the person's newer
	 * save. Every record counts as theirs without the sender (some tests).
	 */
	private IntPredicate mineHere = id -> true;

	@Autowired(required = false)
	public void setSender(CloudRecordsSender sender) {
		this.mineHere = sender::isMineHere;
	}

	/** For the tests */
	void setMineHere(IntPredicate mineHere) {
		this.mineHere = mineHere;
	}

	/** For the tests: the reload of the plots stood in for. */
	CloudOwnRecordsFetcher(LocalPropertiesService properties, CloudApiClient api, DataImportExportService data, EarthSurveyService surveys,
			NoticeService notices, Runnable reload) {
		this.properties = properties;
		this.api = api;
		this.data = data;
		this.surveys = surveys;
		this.notices = notices;
		this.reload = reload;
	}

	/** Asked for by joining or opening a cloud project (CloudService), done at the next start. */
	public static void requestAtNextStart(LocalPropertiesService properties) {
		properties.setValue(EarthProperty.CLOUD_FETCH_OWN_RECORDS, Boolean.TRUE.toString());
	}

	@Override
	public void onApplicationEvent(ContextRefreshedEvent event) {
		if (!properties.isCloudSyncEnabled() || started) {
			return;
		}
		started = true;
		boolean asked = Boolean.parseBoolean(properties.getValue(EarthProperty.CLOUD_FETCH_OWN_RECORDS));
		if (asked) {
			properties.setValue(EarthProperty.CLOUD_FETCH_OWN_RECORDS, ""); // once (a failure asks again)
		}
		// One thread: at the start (once the survey is loaded), then every CHECK_MINUTES while Collect Earth runs, so plots
		// a coordinator gives meanwhile (a typed name's, People > Names typed in Collect Earth) come without a restart
		ScheduledExecutorService executor = this.executor = Executors.newSingleThreadScheduledExecutor(r -> {
			Thread t = new Thread(r, "CollectEarth-own-cloud-records"); //$NON-NLS-1$
			t.setDaemon(true);
			return t;
		});
		// From now until the first plots are here, the pages say they are being brought: until then the plots the person
		// did on another computer show as not done
		firstFetch = asked;
		executor.execute(() -> {
			try {
				if (!waitForSurvey()) {
					if (asked) {
						requestAtNextStart(properties);
					}
					return;
				}
				if (asked) {
					fetch(false);
				}
				// Also after the first fetch: what the person deleted elsewhere, and this computer's clock
				Set<String> wanted = keysToFetch();
				if (!wanted.isEmpty()) {
					fetch(false, wanted);
				}
			} finally {
				firstFetch = false;
			}
		});
		executor.scheduleWithFixedDelay(this::check, CHECK_MINUTES, CHECK_MINUTES, TimeUnit.MINUTES);
	}

	/**
	 * How often the server is asked whether it has more of the account's records than this computer: one small request
	 * (keys and save times). Two minutes, not ten: the same person on two computers sees a plot saved on the other one
	 * done after a moment, as they expect (or at once with Synchronize now)
	 */
	static final long CHECK_MINUTES = 2;

	/**
	 * The check every CHECK_MINUTES: quiet when there is nothing, offline, or no longer in a cloud project. Only the
	 * records this computer lacks or has an older copy of are downloaded: a computer left open beside the one the person
	 * works on gets the few plots saved meanwhile, not all of theirs at each check.
	 */
	void check() {
		if (properties.isCloudSyncEnabled() && surveys.getCollectSurvey() != null) {
			Set<String> wanted = keysToFetch();
			if (!wanted.isEmpty()) {
				fetch(true, wanted);
			}
		}
	}

	/** The context refreshes more than once at a start (the root and the servlet's): one check per start */
	private volatile boolean started;

	/**
	 * How much later than this computer's copy the server's must be saved to count as newer (the two clocks and their
	 * rounding): a second.
	 */
	static final long NEWER_MS = 1000;

	/** The plot has changes here not sent yet (the form's, or queued): never replaced by the cloud's copy */
	private boolean unsentHere(String recordKey) {
		if (sync == null) {
			return false;
		}
		String state = sync.recordState(recordKey);
		// A conflict is a save the server refused for a newer one of the person's: it is never sent, so nothing waits
		return "pending".equals(state) || ("failed".equals(state) && !sync.inConflict(recordKey)); //$NON-NLS-1$ //$NON-NLS-2$
	}

	/** The save here that the server refused for a newer one of the person's: replaced by it, the conflict is over */
	private boolean inConflictHere(String recordKey) {
		return sync != null && sync.inConflict(recordKey);
	}

	/**
	 * Whether the server has records of the account this computer has none of, or a newer save of one it has (made on the
	 * person's other computer) with nothing unsent here. A record here under another name (a colleague's copy) counts as
	 * there: it is never replaced. Quietly false offline.
	 */
	boolean serverHasMore() {
		return !keysToFetch().isEmpty();
	}

	/** The keys of the records {@link #serverHasMore()} is about: none offline */
	Set<String> keysToFetch() {
		Set<String> wanted = new LinkedHashSet<>();
		try {
			OwnRecordsOnServer onServer = api.ownRecordsOnServer(api.cloudDestination());
			checkClock(onServer.getServerTime(), System.currentTimeMillis());
			Map<String, Long> there = onServer.getSaved();
			if (there.isEmpty() && onServer.getDeleted().isEmpty()) {
				return wanted;
			}
			Map<String, CollectRecordSummary> here = new HashMap<>();
			for (CollectRecordSummary summary : surveys.getRecordSummariesSavedSince(new Date(0))) {
				here.put(String.join(",", summary.getRootEntityKeyValues()), summary);
			}
			takeAwayDeleted(onServer.getDeleted(), here);
			for (Map.Entry<String, Long> e : there.entrySet()) {
				CollectRecordSummary mine = here.get(e.getKey());
				if (mine == null || (e.getValue() > modifiedAt(mine) + NEWER_MS && replaceable(e.getKey(), mine))) {
					wanted.add(e.getKey());
				}
			}
		} catch (Exception e) {
			logger.debug("Could not ask the cloud project which of the account's records it has: {}", e.getMessage()); //$NON-NLS-1$
			wanted.clear();
		}
		return wanted;
	}

	private boolean waitForSurvey() {
		long until = System.currentTimeMillis() + SURVEY_WAIT_MS;
		while (surveys.getCollectSurvey() == null) {
			if (System.currentTimeMillis() > until) {
				return false;
			}
			try {
				Thread.sleep(500);
			} catch (InterruptedException e) {
				Thread.currentThread().interrupt();
				return false;
			}
		}
		return true;
	}

	/** {@link #fetch(boolean)} as at the start: a failure is said */
	int fetch() {
		return fetch(false);
	}

	/**
	 * Brings them: how many plots were added to this computer (-1 when it failed, and is asked again for the next start).
	 * The check every few minutes ({@code quiet}) does not say a failure: it tries again at the next check.
	 */
	synchronized int fetch(boolean quiet) {
		return fetch(quiet, null);
	}

	/** {@link #fetch(boolean)}, only the records of those keys (all of them when null) */
	synchronized int fetch(boolean quiet, Set<String> keys) {
		File file = null;
		XMLDataImportProcess process = null;
		List<String> settled = new ArrayList<>();
		fetching = true;
		try {
			OwnRecords own = keys == null ? api.downloadOwnRecords(api.cloudDestination()) : api.downloadOwnRecords(api.cloudDestination(), keys);
			file = own.getFile();
			if (own.getCount() == 0) {
				return 0;
			}
			// Form saves and the deferred flushes take this monitor: none lands between the check of a plot and its replacement
			int toImport;
			synchronized (surveys) {
				surveys.flushAndForgetWorkingRecords();
				// The drafts too: they are the person's plots as they left them
				process = data.getImportSummary(file, true);
				process.call();
				DataImportSummary summary = process.getSummary();
				toImport = summary == null || summary.getRecordsToImport() == null ? 0 : summary.getRecordsToImport().size();
				// A plot this computer has is replaced only by a newer save (made on the person's other computer), and never
				// while it has changes here not sent yet
				List<DataImportSummaryItem> newer = new ArrayList<>();
				if (summary != null && summary.getConflictingRecords() != null) {
					for (DataImportSummaryItem item : summary.getConflictingRecords()) {
						if (isNewerThere(item)) {
							newer.add(item);
						}
					}
				}
				if (toImport == 0 && newer.isEmpty()) {
					return 0;
				}
				data.importRecordsFrom(file, process, newer);
				toImport += newer.size();
				surveys.flushAndForgetWorkingRecords();
				// A save here the server had refused for the newer one just brought: nothing of it is left to send
				for (DataImportSummaryItem item : newer) {
					String key = String.join(",", item.getRecordSummary().getRootEntityKeyValues());
					if (inConflictHere(key)) {
						sync.settleConflict(key);
						settled.add(key);
					}
				}
			}
			reload.run();
			logger.info("Brought {} of the account's own records from the cloud project to this computer ({} replaced an older save here the server had refused)", toImport, settled.size()); //$NON-NLS-1$
			String message = MessageFormat.format(Messages.getString("CloudFetch.done"), toImport); //$NON-NLS-1$
			if (!settled.isEmpty()) {
				message += " " + MessageFormat.format(Messages.getString("CloudFetch.newerElsewhere"), settled.size(), plotsNamed(settled)); //$NON-NLS-1$ //$NON-NLS-2$
			}
			notify(Notice.INFO, message);
			return toImport;
		} catch (Exception e) {
			logger.warn("The account's own records could not be brought from the cloud project: {}", e.getMessage()); //$NON-NLS-1$
			requestAtNextStart(properties);
			if (!quiet) {
				notify(Notice.WARNING, MessageFormat.format(Messages.getString("CloudFetch.failed"), String.valueOf(e.getMessage()))); //$NON-NLS-1$
			}
			return -1;
		} finally {
			fetching = false;
			IOUtils.closeQuietly(process);
			if (file != null) {
				FileUtils.deleteQuietly(file);
			}
		}
	}

	/** The person's plots are being brought to this computer now: the pages say so, as plots done elsewhere show empty until then */
	private volatile boolean fetching;

	/** The first fetch after joining or opening the project has not ended yet */
	private volatile boolean firstFetch;

	public boolean isFetching() {
		return fetching || firstFetch;
	}

	/** At most this many plots are named in a notice */
	private static final int NAMED = 5;

	private static String plotsNamed(List<String> keys) {
		String named = String.join(", ", keys.subList(0, Math.min(NAMED, keys.size()))); //$NON-NLS-1$
		return keys.size() > NAMED ? named + "…" : named; //$NON-NLS-1$
	}

	/**
	 * The plots the person deleted on their other computer are taken off this one too (and out of {@code here}): only
	 * their own copy, saved no later than the deletion, with nothing of it waiting to be sent. A plot saved here since
	 * stays: it is sent as new work and is the person's plot again.
	 */
	private void takeAwayDeleted(Map<String, Long> deleted, Map<String, CollectRecordSummary> here) {
		List<String[]> gone = new ArrayList<>();
		List<String> names = new ArrayList<>();
		long latest = 0;
		for (Map.Entry<String, Long> e : deleted.entrySet()) {
			CollectRecordSummary mine = here.get(e.getKey());
			if (mine != null && modifiedAt(mine) <= e.getValue() && replaceable(e.getKey(), mine)) {
				gone.add(mine.getRootEntityKeyValues().toArray(new String[0]));
				names.add(e.getKey());
				latest = Math.max(latest, e.getValue());
			}
		}
		if (gone.isEmpty()) {
			return;
		}
		int taken;
		synchronized (surveys) {
			// Each is deleted only if still saved no later than the latest deletion: a save landing meanwhile keeps it
			taken = surveys.deleteRecordsSavedBefore(gone, new Date(latest + 1));
		}
		if (taken > 0) {
			names.forEach(here::remove);
			reload.run();
			logger.info("Took {} plots the person deleted on another computer off this one", taken); //$NON-NLS-1$
			notify(Notice.INFO, MessageFormat.format(Messages.getString("CloudFetch.deletedElsewhere"), taken, plotsNamed(names))); //$NON-NLS-1$
		}
	}

	/** How far this computer's clock may be from the server's before the person is told: two minutes */
	static final long CLOCK_TOLERANCE_MS = 120_000;
	/** The notice's kind */
	public static final String CLOCK_NOTICE = "cloudClock";
	private boolean clockSaid;

	/**
	 * Saves are ordered by the times the computers give them: a clock minutes off makes an older save of this computer
	 * win over the person's later one on another computer, or lose to it. Said once per start, with what to do.
	 */
	void checkClock(Long serverTime, long now) {
		if (serverTime == null || clockSaid) {
			return;
		}
		long off = now - serverTime;
		if (Math.abs(off) <= CLOCK_TOLERANCE_MS) {
			return;
		}
		clockSaid = true;
		long minutes = Math.max(1, Math.round(Math.abs(off) / 60_000.0));
		logger.warn("This computer's clock is {} minutes {} the cloud server's", minutes, off > 0 ? "ahead of" : "behind"); //$NON-NLS-1$ //$NON-NLS-2$ //$NON-NLS-3$
		if (notices != null) {
			notices.post(new Notice(CLOCK_NOTICE, Notice.WARNING, Messages.getString("CloudClock.title"), //$NON-NLS-1$
					MessageFormat.format(Messages.getString(off > 0 ? "CloudClock.ahead" : "CloudClock.behind"), minutes))); //$NON-NLS-1$ //$NON-NLS-2$
		}
	}

	/** The cloud's copy of a plot this computer has is newer, and the copy here may be replaced by it */
	private boolean isNewerThere(DataImportSummaryItem item) {
		CollectRecordSummary there = item.getRecordSummary();
		CollectRecordSummary here = item.getConflictingRecordSummary();
		if (there == null || here == null || there.getModifiedDate() == null) {
			return false;
		}
		if (there.getModifiedDate().getTime() <= modifiedAt(here) + NEWER_MS) {
			return false;
		}
		List<String> keys = there.getRootEntityKeyValues();
		return keys != null && replaceable(String.join(",", keys), here);
	}

	/** A copy here may be replaced by the person's newer save: it is theirs, and nothing of it waits to be sent */
	private boolean replaceable(String recordKey, CollectRecordSummary here) {
		return !unsentHere(recordKey) && (here.getId() == null || mineHere.test(here.getId()));
	}

	private static long modifiedAt(CollectRecordSummary summary) {
		return summary.getModifiedDate() == null ? 0L : summary.getModifiedDate().getTime();
	}

	private void notify(String severity, String message) {
		if (notices != null) {
			notices.post(new Notice(NOTICE, severity, Messages.getString("CloudFetch.title"), message)); //$NON-NLS-1$
		}
	}
}
