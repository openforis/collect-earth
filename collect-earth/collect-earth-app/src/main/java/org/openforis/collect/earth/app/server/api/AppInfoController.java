package org.openforis.collect.earth.app.server.api;

import java.io.File;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.function.Supplier;

import org.apache.commons.lang3.StringUtils;
import org.openforis.collect.earth.app.EarthConstants.OperationMode;
import org.openforis.collect.earth.app.EarthConstants.UI_LANGUAGE;
import org.openforis.collect.earth.app.service.EarthSurveyService;
import org.openforis.collect.earth.app.service.LocalPropertiesService;
import org.openforis.collect.earth.app.service.LocalPropertiesService.EarthProperty;
import org.openforis.collect.earth.app.service.SurveyGuide;
import org.openforis.collect.earth.app.service.UpdateIniUtils;
import org.openforis.collect.earth.app.service.WindowLayoutService;
import org.openforis.collect.earth.app.view.Messages;
import org.openforis.collect.model.CollectSurvey;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/** What the app bar shows (app.ts), and the operator it lets the user change. */
@RestController
public class AppInfoController {

	/** The user manual the installer puts next to Collect Earth (CollectEarthMenu) */
	static final String USER_MANUAL = "UserManual.pdf";

	private final LocalPropertiesService properties;
	/** The project name, from the survey: a supplier, as the survey changes when another project is loaded */
	private final Supplier<String> projectName;
	/** Where the installed version is read from, once (see version()) */
	private final Supplier<String> installedVersion;
	private volatile String version;
	/** The survey's guide, if it has one: a supplier, as the survey changes */
	private final Supplier<File> surveyGuide;
	private final Supplier<String> buildDate;
	private volatile String build;
	private final File manual;
	/**
	 * Who is collecting was answered since Collect Earth started ({@link #whoConfirmed}): with Settings' "ask who is
	 * collecting at each start", the pages ask once per start
	 */
	private volatile boolean whoAnswered;

	@Autowired
	public AppInfoController(LocalPropertiesService properties, EarthSurveyService surveys) {
		this(properties, () -> {
			CollectSurvey survey = surveys.getCollectSurvey();
			// the UI language is only read when there is a survey, as before
			return survey == null ? null : projectName(survey, properties.getUiLanguage().getLocale().getLanguage());
		}, UpdateIniUtils::getVersionNameInstalled, surveys::getSurveyGuide, () -> new UpdateIniUtils().getBuildDate(), new File(USER_MANUAL));
	}

	/** For the tests, which have no survey to load nor update.ini to read */
	AppInfoController(LocalPropertiesService properties, Supplier<String> projectName, Supplier<String> installedVersion,
			Supplier<File> surveyGuide, Supplier<String> buildDate, File manual) {
		this.properties = properties;
		this.projectName = projectName;
		this.installedVersion = installedVersion;
		this.surveyGuide = surveyGuide;
		this.buildDate = buildDate;
		this.manual = manual;
	}

	/**
	 * The name of the survey the pages show: see {@link EarthSurveyService#projectName(CollectSurvey, String)}.
	 * Package-private for the tests, which stub the supplier that calls it.
	 *
	 * @param language the UI language, as a two-letter code
	 */
	static String projectName(CollectSurvey survey, String language) {
		return EarthSurveyService.projectName(survey, language);
	}

	@GetMapping("/api/app")
	public Map<String, Object> app() {
		Map<String, Object> app = new LinkedHashMap<>();
		app.put("project", projectName.get());
		String operator = properties.getOperator();
		app.put("operator", operator);
		app.put("language", properties.getUiLanguage().getLocale().getLanguage());
		app.put("version", version());
		// Stage 5: the title, the Help menu and the About dialog, the cloud login
		boolean cloud = properties.isCloudSyncEnabled();
		app.put("cloud", cloud);
		// In cloud mode the operator is the user logged in (CollectEarthWindow.promptCloudLogin): none means not logged in.
		// No token either: the server stopped taking it (CloudSyncService.signedOut), so the login is asked for again
		app.put("cloudLoginNeeded", cloud && (StringUtils.isBlank(operator) || StringUtils.isBlank(properties.getCloudSyncToken())));
		// A computer several people collect on: who is collecting, asked once at each start when someone is named (nobody
		// named is asked anyway: the name, or the cloud sign-in)
		boolean named = cloud ? !Boolean.TRUE.equals(app.get("cloudLoginNeeded")) : StringUtils.isNotBlank(operator);
		app.put("askWho", properties.isAskWhoAtStart() && !whoAnswered && named);
		app.put("errorsShown", Boolean.TRUE.equals(properties.isExceptionShown()));
		// The survey's guide: an address the project file carries (from 2.0), or the file inside an older one
		File guide = surveyGuide.get();
		app.put("surveyGuide", SurveyGuide.addressOf(properties.getValue(EarthProperty.SURVEY_GUIDE_URL)) != null
				|| (guide != null && guide.exists() && guide.canRead()));
		app.put("manual", manual.exists() && manual.canRead());
		app.put("build", build());
		app.put("java", System.getProperty("java.version"));
		app.put("languages", languages());
		// A client of another Collect Earth has no data of its own: the Swing window disabled the entries that act on it
		app.put("client", properties.getOperationMode() == OperationMode.CLIENT_MODE);
		app.put("intro", intro(operator));
		return app;
	}

	/** The prefix of the ids of the tips, among what the introduction has shown (intro.ts) */
	static final String TIP_PREFIX = "tip.";
	/** An id of the introduction: a short name of letters, digits, dots and hyphens */
	private static final java.util.regex.Pattern INTRO_ID = java.util.regex.Pattern.compile("[A-Za-z0-9.-]{1,40}");
	/** At most this many ids are kept: the pages have a dozen */
	private static final int MAX_INTRO_IDS = 60;

	/**
	 * The introduction to the interface (intro.ts): what it has shown here, whether the tips are on, and whether this is
	 * someone who used Collect Earth before 2.0, decided once: at the first start that has the introduction, a new
	 * installation has no operator yet, and one that was in use has.
	 */
	private Map<String, Object> intro(String operator) {
		Boolean earlier = properties.getIntroEarlierUser();
		if (earlier == null) {
			earlier = StringUtils.isNotBlank(operator);
			properties.setIntroEarlierUser(earlier);
		}
		Map<String, Object> intro = new LinkedHashMap<>();
		intro.put("seen", new ArrayList<>(properties.getIntroSeen()));
		intro.put("tips", properties.isIntroTips());
		intro.put("earlierUser", earlier);
		return intro;
	}

	/** What the introduction has shown since, and the switch of its tips. */
	public static class IntroRequest {
		public List<String> seen;
		public Boolean tips;
	}

	/**
	 * Adds what the introduction has shown (it is never shown twice), and switches the tips: switched on again, they
	 * start over, so each shows once more.
	 */
	@PutMapping("/api/app/intro")
	public Map<String, Object> intro(@RequestBody IntroRequest request) {
		java.util.Set<String> seen = new java.util.LinkedHashSet<>(properties.getIntroSeen());
		boolean changed = false;
		if (request.tips != null && request.tips != properties.isIntroTips()) {
			properties.setIntroTips(request.tips);
			if (request.tips) {
				changed = seen.removeIf(id -> id.startsWith(TIP_PREFIX));
			}
		}
		if (request.seen != null) {
			for (String id : request.seen) {
				if (id != null && INTRO_ID.matcher(id).matches() && seen.size() < MAX_INTRO_IDS && seen.add(id)) {
					changed = true;
				}
			}
		}
		if (changed) {
			properties.setIntroSeen(seen);
		}
		return intro(properties.getOperator());
	}

	private static List<Map<String, String>> languages() {
		List<Map<String, String>> languages = new ArrayList<>();
		for (UI_LANGUAGE language : UI_LANGUAGE.values()) {
			Map<String, String> entry = new LinkedHashMap<>();
			entry.put("code", language.name());
			entry.put("label", language.getLabel());
			languages.add(entry);
		}
		return languages;
	}

	/** The build date, read once as the version is */
	private String build() {
		if (build == null) {
			build = buildDate.get();
		}
		return build;
	}

	/** The Language menu: the setting, and the texts of the dialogs that are still Swing; the page then reloads itself. */
	@PutMapping("/api/app/language")
	public void language(@RequestBody Map<String, String> body) {
		UI_LANGUAGE language;
		try {
			language = UI_LANGUAGE.valueOf(java.util.Objects.toString(body.get("language"), "").trim().toUpperCase(Locale.ROOT));
		} catch (IllegalArgumentException e) {
			throw new ApiException("language.unknown", Messages.getString("AppInfoController.languageUnknown"));
		}
		boolean changed = language != properties.getUiLanguage();
		properties.setUiLanguage(language);
		Messages.setLocale(language.getLocale());
		if (changed) {
			// Google Earth Web speaks the language its browser was started in (BrowserService.acceptLanguages): started
			// again, off this request, as the page reloads meanwhile
			Thread restart = new Thread(restartImagery, "Imagery browser in the new language");
			restart.setDaemon(true);
			restart.start();
		}
	}

	/** Starts the imagery browser again, in the new language; nothing in the tests */
	private Runnable restartImagery = () -> {
	};

	@Autowired(required = false)
	void setWindowLayout(WindowLayoutService layout) {
		restartImagery = layout::restartImageryBrowser;
	}

	/**
	 * The installed version, read from update.ini the first time it is asked for: it does not change while the
	 * application runs, and when the file is missing, as when running from the IDE, every read logs an error, which goes
	 * to Sentry. UpdateIniUtils then answers "unknown", which is kept like any other value. Two first requests at once
	 * may both read it, which does no harm.
	 */
	private String version() {
		if (version == null) {
			version = installedVersion.get();
		}
		return version;
	}

	/** Who is collecting was answered at this start: the person named goes on, or switched ({@code askWho} not asked again) */
	@PostMapping("/api/app/who-confirmed")
	public void whoConfirmed() {
		whoAnswered = true;
	}

	@PutMapping("/api/app/operator")
	public void operator(@RequestBody Map<String, String> body) {
		// In cloud mode the operator is the user of the cloud login, as in the Swing main window, which ignores the field
		if (properties.isCloudSyncEnabled()) {
			throw new ApiException("operator.cloud", Messages.getString("AppInfoController.operatorCloud"));
		}
		String operator = body.get("operator") == null ? "" : body.get("operator").trim();
		// The rule of the Swing main window (CollectEarthWindow.updateOperatorName), which User.nameLength states
		if (operator.length() <= 5 || operator.length() >= 50) {
			throw new ApiException("operator.length", Messages.getString("User.nameLength"));
		}
		properties.saveOperator(operator);
	}
}
