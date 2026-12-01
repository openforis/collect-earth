package org.openforis.collect.earth.app.service.cloud;

import java.io.IOException;
import java.text.MessageFormat;
import java.util.List;

import org.apache.commons.lang3.StringUtils;
import org.openforis.collect.earth.app.service.LocalPropertiesService;
import org.openforis.collect.earth.app.service.RestartService;
import org.openforis.collect.earth.app.service.cloud.CloudApiClient.ProjectOffer;
import org.openforis.collect.earth.app.service.cloud.CloudService.InvalidCloudRequestException;
import org.openforis.collect.earth.app.service.notices.Notice;
import org.openforis.collect.earth.app.service.notices.NoticeService;
import org.openforis.collect.earth.app.view.Messages;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

/**
 * The projects a coordinator added the person to by their username or email, waiting for their answer (the cloud
 * server's /v1/me/offers): at a start, every server signed in to here is asked, and each project is a notice of the
 * pages. Accepting makes the person a member and opens the project as Project > Switch project does (it downloads the
 * project file and the person's plots, then Collect Earth starts again); declining forgets it; later asks again at the
 * next start. A server older than the offers answers none.
 */
@Component
public class ProjectOffersService {

	public static final String NOTICE = "cloudProjectOffer"; //$NON-NLS-1$
	static final String ACCEPT = "accept"; //$NON-NLS-1$
	static final String DECLINE = "decline"; //$NON-NLS-1$
	static final String LATER = "later"; //$NON-NLS-1$
	/** Opening a project over a survey with other people's plots on this computer: asked first (cloud.othersRecords) */
	static final String OPEN_ANYWAY = "openAnyway"; //$NON-NLS-1$
	private static final String OTHERS_RECORDS = "cloud.othersRecords"; //$NON-NLS-1$

	private final Logger logger = LoggerFactory.getLogger(ProjectOffersService.class);

	private final CloudApiClient api;
	private final LocalPropertiesService properties;
	private final CloudService cloud;
	private final NoticeService notices;
	private final Runnable restart;

	@Autowired
	public ProjectOffersService(CloudApiClient api, LocalPropertiesService properties, CloudService cloud, NoticeService notices, RestartService restart) {
		this(api, properties, cloud, notices, (Runnable) restart);
	}

	/** For the tests, which cannot let the process restart */
	ProjectOffersService(CloudApiClient api, LocalPropertiesService properties, CloudService cloud, NoticeService notices, Runnable restart) {
		this.api = api;
		this.properties = properties;
		this.cloud = cloud;
		this.notices = notices;
		this.restart = restart;
	}

	/** At a start (StartupNotices): the offers of every server signed in to here, each as a notice. Never throws. */
	public void check() {
		if (notices.hasPending(NOTICE)) {
			return;
		}
		for (String server : properties.getCloudAccounts().keySet()) {
			String token = properties.getCloudToken(server);
			if (StringUtils.isBlank(token)) {
				continue;
			}
			List<ProjectOffer> offers;
			try {
				offers = api.listOffers(server, token);
			} catch (IOException | RuntimeException e) {
				// A session ended, or the server out of reach: asked again at the next start
				logger.info("The projects waiting for an answer on {} could not be listed: {}", server, e.getMessage()); //$NON-NLS-1$
				continue;
			}
			for (ProjectOffer offer : offers) {
				if (offer.getId() != null && offer.getProjectId() != null) {
					post(server, offer);
				}
			}
		}
	}

	private void post(String server, ProjectOffer offer) {
		String project = StringUtils.defaultIfBlank(offer.getProjectName(), offer.getProjectId());
		String role = roleName(offer.getRole());
		String host = CloudService.hostOf(server);
		String message = StringUtils.isNotBlank(offer.getOfferedBy())
				? MessageFormat.format(Messages.getString("CloudOffer.messageBy"), project, role, host, offer.getOfferedBy()) //$NON-NLS-1$
				: MessageFormat.format(Messages.getString("CloudOffer.message"), project, role, host); //$NON-NLS-1$
		Notice notice = new Notice(NOTICE, Notice.INFO, Messages.getString("CloudOffer.title"), message) //$NON-NLS-1$
				.option(ACCEPT, Messages.getString("CloudOffer.accept")) //$NON-NLS-1$
				.option(DECLINE, Messages.getString("CloudOffer.decline")) //$NON-NLS-1$
				.option(LATER, Messages.getString("CloudOffer.later")); //$NON-NLS-1$
		notices.post(notice, chosen -> answer(server, offer, project, chosen));
	}

	/** What the person chose: accepted (then opened), declined, or later (nothing: asked at the next start) */
	void answer(String server, ProjectOffer offer, String project, String chosen) {
		if (!ACCEPT.equals(chosen) && !DECLINE.equals(chosen)) {
			return;
		}
		String token = properties.getCloudToken(server);
		try {
			if (DECLINE.equals(chosen)) {
				api.declineOffer(server, token, offer.getId());
				return;
			}
			api.acceptOffer(server, token, offer.getId());
		} catch (IOException | RuntimeException e) {
			logger.warn("The answer to the project {} could not be sent to {}", offer.getProjectId(), server, e); //$NON-NLS-1$
			notices.post(new Notice(NOTICE, Notice.WARNING, Messages.getString("CloudOffer.title"), //$NON-NLS-1$
					MessageFormat.format(Messages.getString("CloudOffer.failed"), CloudService.hostOf(server), String.valueOf(e.getMessage())))); //$NON-NLS-1$
			return;
		}
		open(server, offer.getProjectId(), project, false);
	}

	/** The project accepted, downloaded and opened: Collect Earth starts again on it */
	void open(String server, String projectId, String project, boolean othersConfirmed) {
		try {
			cloud.open(projectId, server, othersConfirmed);
		} catch (InvalidCloudRequestException e) {
			if (OTHERS_RECORDS.equals(e.getCode()) && !othersConfirmed) {
				// Other people's plots on this computer in the survey it replaces: said, and opened only when confirmed
				Notice notice = new Notice(NOTICE, Notice.WARNING, Messages.getString("CloudOffer.title"), e.getMessage()) //$NON-NLS-1$
						.option(OPEN_ANYWAY, Messages.getString("CloudOffer.openAnyway")) //$NON-NLS-1$
						.option(LATER, Messages.getString("CloudOffer.notNow")); //$NON-NLS-1$
				notices.post(notice, chosen -> {
					if (OPEN_ANYWAY.equals(chosen)) {
						open(server, projectId, project, true);
					}
				});
				return;
			}
			notOpened(project, e.getMessage());
			return;
		} catch (IOException | RuntimeException e) {
			logger.warn("The project {} accepted could not be opened", projectId, e); //$NON-NLS-1$
			notOpened(project, String.valueOf(e.getMessage()));
			return;
		}
		restart.run();
	}

	/** Joined, but not opened here: where to open it from later */
	private void notOpened(String project, String why) {
		notices.post(new Notice(NOTICE, Notice.WARNING, Messages.getString("CloudOffer.title"), //$NON-NLS-1$
				MessageFormat.format(Messages.getString("CloudOffer.joinedNotOpened"), project, why))); //$NON-NLS-1$
	}

	/** The role as the person reads it: collector, reviewer or coordinator (a role this version does not know: collector) */
	static String roleName(String role) {
		String known = "admin".equals(role) || "reviewer".equals(role) ? role : "operator"; //$NON-NLS-1$ //$NON-NLS-2$ //$NON-NLS-3$
		return Messages.getString("CloudOffer.role." + known); //$NON-NLS-1$
	}
}
