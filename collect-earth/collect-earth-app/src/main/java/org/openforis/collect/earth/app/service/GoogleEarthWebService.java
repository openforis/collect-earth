package org.openforis.collect.earth.app.service;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.time.Duration;
import java.util.Deque;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentLinkedDeque;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.BooleanSupplier;

import javax.annotation.PostConstruct;
import javax.annotation.PreDestroy;

import org.openforis.collect.earth.app.desktop.ServerController;
import org.openforis.collect.earth.app.service.LocalPropertiesService.EarthProperty;
import org.openforis.collect.earth.app.service.imagery.ImageryBrowser;
import org.openforis.collect.earth.app.service.imagery.ImagerySource;
import org.openforis.collect.earth.app.service.imagery.ImageryTab;
import org.openforis.collect.earth.app.service.imagery.PageScriptException;
import org.openforis.collect.earth.app.service.imagery.TabClosedException;
import org.openforis.collect.earth.app.view.Messages;
import org.openforis.collect.earth.sampler.model.SimplePlacemarkObject;
import org.openforis.collect.model.CollectSurvey;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

/**
 * Drives Google Earth Web, the plot viewer, with the plots map in a panel of its page, in its tab
 * of the imagery window ({@link ImageryBrowser}). Google Earth Web has no API:
 * the camera is moved through the page URL and the plot outline is drawn by an injected script
 * (resources/javascript_google_earth_web.fmt).
 *
 * <ul>
 * <li>Requests are coalesced: while the window is busy only the most recent plot is kept,
 * so stepping quickly through plots never replays a backlog.</li>
 * <li>Once loaded, the window is moved to the next plot without reloading when Google Earth
 * Web supports it (detected at run time), otherwise with a single page load.</li>
 * <li>A watchdog re-draws the outline if the page was reloaded and notices a closed tab.</li>
 * <li>While another tab is shown, the camera is not read: nobody can move a hidden map, and the
 * browser slows down the timers of hidden pages, which would report stale positions. A camera
 * move from the plots map meanwhile waits for the tab to be shown, and the outline is redrawn
 * then.</li>
 * <li>The imagery window keeps its browser profile, so Google's cookie consent, sign-in and the
 * user's Google Earth Web settings survive restarts; while Google waits for the user (consent,
 * sign-in) the state is WAITING and the plot is shown as soon as Google Earth Web is reached.</li>
 * <li>The state, and where the camera looks, are reported to the plots map
 * (/googleEarthWeb/status); the map sends the neighbouring plots and their statuses
 * (/googleEarthWeb/context), drawn around the current plot.</li>
 * </ul>
 */
@Component
public class GoogleEarthWebService {

	public enum State { CLOSED, OPENING, MOVING, READY, WAITING, ERROR }

	private static final String OVERLAY_TEMPLATE = "resources/javascript_google_earth_web.fmt";
	/** How long Chrome may take to show the title of a page as the one of its window. */
	private static final long WINDOW_TITLE_DELAY_MILLIS = 1000;
	/** The plots map in a panel of the page. */
	private static final String PANEL_TEMPLATE = "resources/javascript_plots_map_panel.fmt";
	private static final String OVERLAY_TAG = "__collectEarthGewOverlay";

	/**
	 * How long to wait for Google Earth Web to follow an in-page navigation, from the first time its URL could be read
	 * after the push: the worker of the imagery window may be busy meanwhile (opening a tab takes seconds), and a wait
	 * spent behind it says nothing about Google Earth Web.
	 */
	private static final long IN_PAGE_NAVIGATION_TIMEOUT_MILLIS = 4000;
	/** How long at most an in-page navigation is waited for whatever the worker does. */
	private static final long IN_PAGE_NAVIGATION_MAX_MILLIS = 12000;
	/** How often the URL is read while waiting for an in-page navigation. */
	private static final long IN_PAGE_NAVIGATION_POLL_MILLIS = 150;
	/**
	 * How long a page load waits for the camera to be back at the plot: Google Earth Web starting writes a globe seen from
	 * afar (@0,0, 22,000 km) for a few seconds before it flies to the camera of the URL.
	 */
	private static final long CAMERA_BACK_TIMEOUT_MILLIS = 10000;
	private static final long CAMERA_BACK_POLL_MILLIS = 250;
	/**
	 * How long the first of the two flights to a plot of unknown ground ({@link #flyTwice}) is waited for to stop short
	 * of the ground: 3 to 5 s, the longer from the other side of the globe. Below sea level it is not stopped, but ends
	 * all the same, which is seen too.
	 */
	private static final long GROUND_FLIGHT_TIMEOUT_MILLIS = 9000;
	/**
	 * The distance of the first flight ({@link #groundSeekingUrl}): 1 m above sea level, below the ground anywhere but in
	 * the few places below the sea. Aimed 400 m above sea level, a plot whose ground is lower than that was not stopped,
	 * and nothing was told: a plot at 256 m in Papua New Guinea was seen from 40 m.
	 */
	static final int GROUND_SEEKING_DISTANCE = 1;
	/**
	 * The distance of the camera a page is loaded at for a plot flown to twice: above any ground. A page loaded at the
	 * first flight's camera, or at one under the ground, ended at a camera of no distance ("10a,0d"), and no flight
	 * down from it told the ground; from this one it does.
	 */
	static final int ABOVE_ANY_GROUND_DISTANCE = 9000;
	private static final long LOADED_CAMERA_PAUSE_MILLIS = 700;
	/** A camera farther than this from the ground is the globe Google Earth Web shows while it starts, not a plot. */
	static final double GLOBE_DISTANCE_METERS = 1e6;
	/** How many more times the URL of a page that did not answer is read before going on without it, and how often. */
	private static final int PAGE_URL_RETRIES = 3;
	private static final long PAGE_URL_RETRY_MILLIS = 300;
	/**
	 * The decisions on Google Earth Web's camera that the overlay includes (javascript_google_earth_web.fmt), run by
	 * {@link #inPageProbeScript()} and {@link #animationOffPreloadScript()} too. Read like the templates, from the folder
	 * Collect Earth runs in.
	 */
	static final String CAMERA_SCRIPT = "resources/javascript_google_earth_web_camera.js";
	/** {@link #inPageProbeScript()}, once read. */
	private static volatile String inPageProbeScript;
	/** Also how often the camera is read for the plots map, which follows it. */
	private static final long WATCHDOG_PERIOD_MILLIS = 500;
	/**
	 * While the tab is hidden, the watchdog asks the browser whether it is still there every this many checks (10 s): a
	 * window closed whole sends no event, and is otherwise noticed only at the next plot.
	 */
	private static final int HIDDEN_LIVENESS_CHECK_TICKS = 20;
	/**
	 * How long the watchdog leaves the page alone after it was too busy to run its check (Google Earth Web starting):
	 * each check of a busy page holds up the commands of the other tabs for the timeout of a script.
	 */
	private static final long BUSY_PAGE_PAUSE_MILLIS = 5000;
	/** How often, and how many times, the watchdog draws again an outline that could not be drawn: see {@link #retryOutline()}. */
	private static final long OUTLINE_RETRY_MILLIS = 5000;
	private static final int OUTLINE_RETRIES = 12;
	/** As cheap a command as there is: only whether the tab answers matters. */
	private static final String LIVENESS_SCRIPT = "return 1;";
	/** The ground altitude learnt at one place is used for camera URLs up to this far away. */
	private static final double GROUND_ALTITUDE_RANGE_METERS = 50000;
	// Message codes for the plots map, which shows them translated (gew.msg.* in i18n.ts)
	private static final String MESSAGE_NO_BROWSER = "no_browser";
	private static final String MESSAGE_OUTLINE_FAILED = "outline_failed";
	private static final String MESSAGE_OPEN_FAILED = "open_failed";

	/** Information bar texts in the Collect Earth UI language (Messages*.properties). */
	private static final String[] LABEL_KEYS = { "plot", "hintTilted", "hintOutOfView", "hintUnavailable", "topDown",
			"topDownTooltip" };
	/** How long a page load of Google Earth Web may take; its WebGL start is slow on a slow machine. */
	private static final Duration PAGE_LOAD_TIMEOUT = Duration.ofSeconds(60);

	/** What injecting the plot outline came to; SUPERSEDED: given up for a newer plot (see {@link #isSuperseded()}). */
	private enum Outline { DRAWN, PAGE_NOT_READY, FAILED, SUPERSEDED }

	/** What moving the page to the plot in-page came to. */
	private enum Move { MOVED, NOT_FOLLOWED, SUPERSEDED }

	/** Whether the document can take the outline; cannot throw, so a page not ready is never taken as a fault. */
	private static final String BODY_READY_SCRIPT = "return !!document.body;";
	private static final Duration BODY_READY_TIMEOUT = Duration.ofSeconds(5);
	/** What the overlay template returns when the document had no body to draw in. */
	private static final String OVERLAY_NO_BODY = "no_body";

	/** Camera URL, window size and whether the overlay is armed, in one round trip. */
	private static final String PAGE_STATE_SCRIPT = "return [location.href, window.innerWidth, window.innerHeight, !!window."
			+ OVERLAY_TAG + ", !!document.querySelector('div[data-ce-panel]')];";

	/**
	 * Pushes the plot URL onto the history and fires popstate, which Google Earth Web's
	 * router may follow by flying the camera. The previous plot's overlay is stopped first:
	 * it reads the camera from the URL and would draw the old plot at the new position.
	 * Where the camera was and when it was sent are kept for the outline of the plot, injected
	 * once Google Earth Web took the URL: how long the flight can take depends on both (see
	 * javascript_google_earth_web_camera.js).
	 */
	static final String IN_PAGE_NAVIGATION_SCRIPT =
			"var o = window." + OVERLAY_TAG + "; if (o && o.stop) { o.stop(); }"
			+ "window.__collectEarthGewSent = { url: arguments[0], from: location.href, at: Date.now() };"
			+ "history.pushState(null, '', arguments[0]);"
			+ "window.dispatchEvent(new PopStateEvent('popstate', { state: null }));";

	/**
	 * The same, keeping the overlay: the plot does not change, only where the camera looks. The overlay
	 * hides until the camera has flown there.
	 */
	static final String CAMERA_MOVE_SCRIPT = "var from = location.href;"
			+ "history.pushState(null, '', arguments[0]);"
			+ "window.dispatchEvent(new PopStateEvent('popstate', { state: null }));"
			+ "var o = window." + OVERLAY_TAG + "; if (o && o.expectFlight) { o.expectFlight(arguments[0], from, Date.now()); }";

	private final Logger logger = LoggerFactory.getLogger(GoogleEarthWebService.class);

	@Autowired
	private BrowserService browserService;

	@Autowired
	private GeolocalizeMapService geolocalizeMapService;

	@Autowired
	private LocalPropertiesService localPropertiesService;

	@Autowired
	private ImageryBrowser imageryBrowser;

	@Autowired
	private EarthSurveyService earthSurveyService;

	/** The address of the plots map in the panel of the page, null when it has none; see {@link #syncPanel()}. */
	private volatile String panelShown;
	private volatile String panelScript;

	private final Object lock = new Object();
	/** The plot to show next, the one of the latest selection that arrived; see {@link #showPlot}. */
	private final AtomicReference<Selection> pending = new AtomicReference<>();
	/** The selection number of the plot shown last (see {@link #showPlot}); written holding {@link #lock}. */
	private volatile long shownSelection = Long.MIN_VALUE;
	/** The plot currently shown (null: overview, or nothing yet). */
	private volatile SimplePlacemarkObject current;
	/** Whether Google Earth Web follows in-page navigation, as learnt from the plots shown. */
	private final InPageNavigation inPage = new InPageNavigation();

	private volatile State state = State.CLOSED;
	private volatile String statePlotId;
	private volatile String stateMessage;
	/** Notified at each change of the state; see {@link #awaitShown}. */
	private final Object stateChanged = new Object();
	/** The selection number of the plot being shown when the state was set last ({@link #shownSelection}). */
	private volatile long stateSelection = Long.MIN_VALUE;
	/** How long {@link #awaitShown} waits for a closed Google Earth Web to start opening before it stops waiting. */
	static final long CLOSED_GRACE_MILLIS = 500;
	/** Where the Google Earth Web camera looks (null when unknown or not top-down). */
	private volatile Map<String, Object> view;
	/**
	 * Neighbouring plots sent by the plots map for one plot, replaced as a whole: the id and the JSON written apart could
	 * be read as the id of one plot with the neighbours of the one before.
	 */
	private volatile Context context = new Context(null, "[]");
	/** The context the outline was drawn with last; guarded by {@link #lock}. See {@link #contextChangedFor}. */
	private Context drawnContext;
	/** Whether a redraw for new neighbours is queued on the watchdog's thread and has not started: see {@link #setContext}. */
	private final AtomicBoolean redrawQueued = new AtomicBoolean();
	/** Camera position requested by the plots map, latest only: {latitude, longitude, heightMeters}. */
	private final AtomicReference<double[]> pendingCamera = new AtomicReference<>();
	/** The latest camera position asked for while the tab was hidden, applied when it is shown; null if none. */
	private final AtomicReference<double[]> cameraWhileHidden = new AtomicReference<>();
	/** Counts the plots shown: a camera move asked for before a plot was shown is dropped. */
	private final AtomicLong showCount = new AtomicLong();
	/**
	 * The altitudes of the ground learnt from the URLs Google Earth Web writes (it aims at the ground), with where each
	 * was learnt, the newest first: one per place ({@link #SAME_GROUND_METERS}), {@link #GROUNDS_KEPT} at most. A plot is
	 * aimed at the one learnt nearest it ({@link #groundAltitudeNear}). Kept per place, not only the last: the survey
	 * area's was lost to a plot far away, and its plots were then aimed at sea level, under the hills, and showed black.
	 */
	private final Deque<LearntGround> grounds = new ConcurrentLinkedDeque<>();
	private static final int GROUNDS_KEPT = 500;
	/** A ground learnt this near one learnt before replaces it. */
	private static final double SAME_GROUND_METERS = 1000;

	private static final class LearntGround {
		final double latitude;
		final double longitude;
		final double altitude;

		LearntGround(double latitude, double longitude, double altitude) {
			this.latitude = latitude;
			this.longitude = longitude;
			this.altitude = altitude;
		}

		double metresTo(double lat, double lon) {
			double north = (lat - latitude) * 111320;
			double east = GoogleEarthWebUrls.wrapLongitude(lon - longitude) * 111320 * Math.cos(Math.toRadians(lat));
			return Math.hypot(north, east);
		}
	}
	/** The last camera URL Collect Earth wrote, its altitude and distance together. Null before the first. */
	private volatile WrittenCamera written;

	/** The altitude and the distance of a camera URL Collect Earth wrote: read together, never one of one URL and one of another */
	private static final class WrittenCamera {
		final double altitude;
		final double distance;

		WrittenCamera(double altitude, double distance) {
			this.altitude = altitude;
			this.distance = distance;
		}
	}
	/** Altitude of the top-down view the overlay drawn last loads with its button; see {@link #topDownUrl}. */
	private volatile Double topDownAltitude;
	/** A camera this near (~1 cm) the point Collect Earth sent it to is still over it: see {@link #aimAtTheGround}. */
	private static final double EXACT_DEGREES = 1e-7;
	/** Google Earth Web stops a camera aimed below the ground 10 m from it: see {@link #aimAtTheGround}. */
	private static final double STOPPED_SHORT_METERS = 20;
	/** The {@link #showCount} of the plot flown to again aimed at the ground (see {@link #aimAtTheGround}). */
	private volatile long groundAimedFor = -1;
	/** The {@link #showCount} of the plot last flown to twice ({@link #flyTwice}): once per plot shown. */
	private volatile long groundSoughtFor = -1;

	private volatile ScheduledExecutorService watchdog;
	/** Watchdog checks since the tab was last seen visible, or since the last liveness check; watchdog thread only. */
	private int hiddenTicks;
	/** Until when the watchdog leaves a page alone that was too busy to answer it; watchdog thread only. */
	private long busyUntilNanos = System.nanoTime();
	/** How many more times the watchdog draws an outline that failed, and not before when; guarded by {@link #lock}. */
	private int outlineRetriesLeft;
	private long nextOutlineRetryNanos = System.nanoTime();

	/**
	 * The tab being shown again redraws the outline at once (the page's timers were slowed down
	 * while hidden) and applies the camera move asked for meanwhile. On the watchdog's thread, not
	 * the one of the listeners: that may wait for {@link #lock} for as long as a page load, and
	 * would hold up the other listeners meanwhile.
	 */
	@PostConstruct
	void listenToTheImageryWindow() {
		imageryBrowser.onVisibilityChange((source, visible) -> {
			if (source != ImagerySource.GOOGLE_EARTH_WEB || !visible) {
				return;
			}
			inPage.seen();
			ScheduledExecutorService thread = watchdog;
			if (thread == null) {
				return; // never opened: nothing to redraw
			}
			try {
				thread.execute(this::shown);
			} catch (RejectedExecutionException e) {
				// shut down
			}
		});
	}

	private ImageryTab tab() {
		return imageryBrowser.tab(ImagerySource.GOOGLE_EARTH_WEB);
	}

	// ---------- public API ----------

	/** A plot to show, with the number of its selection. */
	private static final class Selection {
		final SimplePlacemarkObject plot;
		final long number;

		Selection(SimplePlacemarkObject plot, long number) {
			this.plot = plot;
			this.number = number;
		}
	}

	/**
	 * Shows the plot in Google Earth Web (opening the window if needed). Returns at once if a newer request arrived
	 * while this one waited for the window, or if a plot selected after this one was shown already: each selection
	 * comes on a thread of its own, so the plot of an earlier one can arrive here last.
	 *
	 * @param selection the number of the plot selection, increasing from one selection to the next (see
	 *                  {@code PlotImageryService}); the plot of the selection shown last is shown again
	 */
	public void showPlot(SimplePlacemarkObject plot, long selection) {
		// The waiting plot of a later selection is not replaced by the one of an earlier selection
		pending.accumulateAndGet(new Selection(plot, selection),
				(waiting, arrived) -> waiting != null && waiting.number > arrived.number ? waiting : arrived);
		synchronized (lock) {
			Selection target = pending.getAndSet(null);
			if (target != null && target.number >= shownSelection) {
				shownSelection = target.number;
				showSelected(target.plot);
			}
		}
	}

	/**
	 * Whether a plot selected after the one being shown waits for it: the plot being shown is then given up at the next
	 * wait (for its page, its in-page move, its outline) and the lock left to the newer one at once, rather than after a
	 * page load of seconds for a plot the user went past. A plot of an earlier selection waiting does not count: it is
	 * never shown after this one.
	 */
	boolean isSuperseded() {
		Selection waiting = pending.get();
		return waiting != null && waiting.number > shownSelection;
	}

	/**
	 * Waits until Google Earth Web is done with the plot of this selection: shown (READY), or waiting for the user or
	 * failed (WAITING, ERROR), for {@code timeoutMillis} at most, or until {@code stop} says so. A state of the same plot
	 * from an earlier selection (A, B, A again) is not taken for it. At once when the plot has no id; after {@link #CLOSED_GRACE_MILLIS} when Google Earth Web stays closed. For the other imagery
	 * sources, whose loads would otherwise take the worker of the imagery window and the machine from Google Earth Web
	 * while it moves to the plot.
	 *
	 * @param selection the number of the plot selection, as given to {@link #showPlot}
	 */
	public void awaitShown(String plotId, long selection, long timeoutMillis, BooleanSupplier stop)
			throws InterruptedException {
		if (plotId == null) {
			return;
		}
		long start = System.nanoTime();
		long end = start + TimeUnit.MILLISECONDS.toNanos(timeoutMillis);
		long closedEnd = start + TimeUnit.MILLISECONDS.toNanos(CLOSED_GRACE_MILLIS);
		synchronized (stateChanged) {
			while (!isDoneWith(plotId, selection) && !stop.getAsBoolean()) {
				long now = System.nanoTime();
				long left = end - now;
				if (left <= 0 || (state == State.CLOSED && now - closedEnd >= 0)) {
					return;
				}
				// Not only on a change of the state: stop may change at any time
				stateChanged.wait(Math.max(1, Math.min(100, TimeUnit.NANOSECONDS.toMillis(left))));
			}
		}
	}

	/** Called holding {@link #stateChanged}. */
	private boolean isDoneWith(String plotId, long selection) {
		State now = state;
		return stateSelection >= selection && plotId.equals(statePlotId) && now != State.OPENING && now != State.MOVING;
	}

	/**
	 * Whether Google Earth Web is closed: never opened, or its tab or window closed by the user (the watchdog notices).
	 * Not while it opens.
	 */
	public boolean isClosed() {
		return state == State.CLOSED;
	}

	/** Shows the plot of the latest selection; holding {@link #lock}. */
	void showSelected(SimplePlacemarkObject plot) {
		show(plot, false);
	}

	/**
	 * Opens the window over the survey area before any plot is selected, so that the first
	 * plot appears quickly and the windows are laid out before work starts. Does nothing if
	 * the window is already open or a plot is being shown.
	 */
	public void openOverview(SimplePlacemarkObject center) {
		if (tab().isOpen()) {
			return;
		}
		synchronized (lock) {
			if (!tab().isOpen() && pending.get() == null && current == null) {
				show(center, true);
			}
		}
	}

	/**
	 * Neighbouring plots (id, status, rings) to draw around {@code plotId}, sent by the plots map with each selection.
	 * Returns at once: the outline is redrawn with them on the watchdog's thread if that plot is shown, by the plot being
	 * shown once it is (see {@link #showIn}), or by the watchdog's next check. Never waiting for {@link #lock} here, which
	 * a plot being shown holds for as long as a page load: the request threads of the plots map would wait as long, and
	 * a few of them would take every connection the browser opens to Collect Earth.
	 * <p>
	 * One redraw queued at most: while it waits (for the lock held through a page load, say), the neighbours sent
	 * meanwhile are all drawn by it, as it reads the latest when it runs. A redraw queued while it runs is queued anew.
	 */
	public void setContext(String plotId, String plotsJson) {
		context = new Context(plotId, plotsJson);
		ScheduledExecutorService thread = watchdog;
		if (thread != null && redrawQueued.compareAndSet(false, true)) {
			try {
				thread.execute(this::redrawForNewContext);
			} catch (RejectedExecutionException e) {
				redrawQueued.set(false); // shut down
			}
		}
	}

	/** On the watchdog's thread: see {@link #setContext}. */
	private void redrawForNewContext() {
		// Before reading the neighbours: those sent from now on queue a redraw of their own
		redrawQueued.set(false);
		try {
			synchronized (lock) {
				redrawIfContextChanged();
			}
		} catch (TabClosedException e) {
			// the watchdog sees it
		} catch (RuntimeException e) {
			logger.debug("Google Earth Web: could not redraw the plot with its neighbours", e);
		}
	}

	/**
	 * Redraws the outline of the plot shown if the plots map sent its neighbours since it was drawn. Holding the lock.
	 * Not while the tab is hidden (see the class comment): {@link #shown()} redraws the outline, with the latest
	 * neighbours, when it is shown again.
	 */
	private void redrawIfContextChanged() {
		SimplePlacemarkObject plot = current;
		if (state == State.READY && plot != null && contextChangedFor(plot) && tab().isOpen() && tab().isVisible()) {
			injectOverlay(plot);
		}
	}

	/** Whether the neighbours of the plot came after its outline was drawn. Holding the lock. */
	private boolean contextChangedFor(SimplePlacemarkObject plot) {
		Context sent = context;
		return sent != drawnContext && plot.getPlacemarkId() != null && plot.getPlacemarkId().equals(sent.plotId);
	}

	/** Neighbouring plots of a plot, as JSON. */
	private static final class Context {
		final String plotId;
		final String json;

		Context(String plotId, String json) {
			this.plotId = plotId;
			this.json = json;
		}
	}

	/**
	 * Moves the Google Earth Web camera to where the user moved the plots map: over that point, with
	 * the same height of ground in view. Only in-page ( a page load per map move would be unusable ),
	 * only while a plot or the overview is shown, and never over a plot shown since it was asked for.
	 * Requests are coalesced like the plots: the latest one wins. While the tab is hidden the latest
	 * one is kept, and applied when it is shown.
	 */
	public void moveCamera(double latitude, double longitude, double heightMeters) {
		if (!canMoveCamera()) {
			return;
		}
		moveCamera(latitude, longitude, heightMeters, showCount.get());
	}

	/** Whether the camera can follow the plots map at all: only by in-page navigation. */
	private boolean canMoveCamera() {
		return inPage.mayFollow();
	}

	/**
	 * @param requestedAfterShow the {@link #showCount} the move belongs to: dropped once another plot was shown, which
	 *                           flew the camera to itself. A move kept while the tab was hidden carries the count from
	 *                           when the tab was shown again, so that it never lands on a plot shown since.
	 */
	private void moveCamera(double latitude, double longitude, double heightMeters, long requestedAfterShow) {
		if (!tab().isVisible()) {
			cameraWhileHidden.set(new double[] { latitude, longitude, heightMeters });
			return;
		}
		pendingCamera.set(new double[] { latitude, longitude, heightMeters });
		synchronized (lock) {
			double[] target = pendingCamera.getAndSet(null);
			if (target == null || showCount.get() != requestedAfterShow || state != State.READY || !tab().isOpen()) {
				return;
			}
			try {
				String href = tab().currentUrl();
				if (!GoogleEarthWebUrls.isGoogleEarthWeb(href)) {
					return;
				}
				tab().evaluate(CAMERA_MOVE_SCRIPT, movedCameraUrl(href, target[0], target[1], target[2]));
			} catch (Exception e) {
				logger.debug("Could not move the Google Earth Web camera", e);
			}
		}
	}

	/** State reported to the plots map. */
	public Map<String, Object> getStatus() {
		Map<String, Object> status = new LinkedHashMap<>();
		status.put("state", state.name());
		status.put("plotId", statePlotId);
		status.put("message", stateMessage);
		status.put("view", view);
		// Whether the camera can follow the plots map ( only without page loads )
		status.put("cameraSync", inPage.mayFollow());
		return status;
	}

	@PreDestroy
	public void stopWatchdog() {
		if (watchdog != null) {
			watchdog.shutdownNow();
		}
	}

	// ---------- showing a plot ----------

	private void show(SimplePlacemarkObject target, boolean overview) {
		String plotId = overview ? null : target.getPlacemarkId();
		if (!overview && isShowing(target)) {
			// Shown already: READY for this selection too (see awaitShown)
			setState(State.READY, plotId, null);
			return;
		}
		showCount.incrementAndGet();
		// A camera move asked for while the tab was hidden belongs to the plot shown before
		cameraWhileHidden.set(null);
		String url = plotUrl(target, overview ? GoogleEarthWebUrls.OVERVIEW_DISTANCE : plotDistance(target));
		BooleanSupplier superseded = this::isSuperseded;
		try {
			try {
				showIn(target, overview, plotId, url, superseded);
			} catch (TabClosedException e) {
				// The user closed the tab or the window while it loaded, or closed the whole window since the last
				// plot, which the browser tells at the first command only: once more, in a tab opened anew
				logger.warn("Google Earth Web: {}; opening it again", e.getMessage());
				showIn(target, overview, plotId, url, superseded);
			}
		} catch (TabClosedException e) {
			// Closed again: the user does not want it now, and the plots map offers to open it
			logger.warn("Google Earth Web: {}", e.getMessage());
			closed();
		} catch (RuntimeException e) {
			if (BrowserService.isCausedBy(e, BrowserNotFoundException.class)) {
				logger.warn("Google Earth Web: no browser for the imagery window: {}", e.getMessage());
				setState(State.ERROR, plotId, MESSAGE_NO_BROWSER);
			} else if (e instanceof IllegalStateException || e instanceof PageScriptException) {
				// A browser busy, hung or slow to start, a script that failed: reported by ImageryBrowser when a fault
				logger.warn("Google Earth Web: the plot could not be shown: {}", e.getMessage());
				setState(State.ERROR, plotId, MESSAGE_OPEN_FAILED);
			} else {
				logger.error("Problems showing the plot in Google Earth Web", e);
				setState(State.ERROR, plotId, MESSAGE_OPEN_FAILED);
			}
		}
	}

	/**
	 * Moves the tab to the plot, in-page when it can, else with a page load that opens the tab if needed. Given up as soon
	 * as {@code superseded} says so: the state is left as it is (MOVING, OPENING), for the newer plot to set, and never
	 * READY for a plot the user went past.
	 */
	private void showIn(SimplePlacemarkObject target, boolean overview, String plotId, String url,
			BooleanSupplier superseded) {
		boolean tabOpen = tab().isOpen();
		String href = tabOpen ? pageUrl() : null;
		// A tab opened blank by the plot change (PlacemarkBrowserServlet opens the tabs first) is new all the same: the
		// plots map says "opening", not "moving". A new window is laid out by WindowLayoutService when its browser starts.
		boolean newTab = !tabOpen || (href != null && href.startsWith("about:"));
		boolean moved = false;
		if (tabOpen && tab().isVisible()) {
			inPage.seen();
		}
		// A plot of unknown ground is flown to twice: first aimed at sea level, which Google Earth Web stops 10 m above
		// the ground and so tells it, then aimed at that ground (see flyTwice). The first flight is pushed in the page: not
		// followed once in-page navigation is given up, and 9 s were waited for nothing
		boolean twice = !overview && seeksGround(target) && inPage.worthTrying();
		if (tabOpen && inPage.worthTrying() && GoogleEarthWebUrls.isGoogleEarthWeb(href)) {
			setState(State.MOVING, plotId, null);
			Move move = navigateInPage(twice ? groundSeekingUrl(target) : url, target, superseded);
			if (move == Move.SUPERSEDED) {
				return;
			}
			moved = move == Move.MOVED;
		}
		if (!moved) {
			twice = twice && inPage.worthTrying(); // the move that just failed may have given it up
			setState(newTab ? State.OPENING : State.MOVING, plotId, null);
			// The camera URL changes the path, so a navigation loads the page: no reload needed
			if (!loadPage(twice ? aboveTheGroundUrl(target) : url, href, superseded)) {
				if (superseded.getAsBoolean()) {
					return;
				}
				logger.warn("Google Earth Web did not load in time");
			}
			inPage.pageLoaded();
		}
		startWatchdog();
		current = overview ? null : target;
		// Loaded, Google Earth Web resets the globe first: the outline drawn from that camera would be wrong, and READY
		// early
		if (!moved && !overview && !awaitCameraAt(target, superseded)) {
			return;
		}
		String page = readPageUrl();
		if (Thread.currentThread().isInterrupted()) {
			return; // Collect Earth quitting
		}
		if (page != null && !GoogleEarthWebUrls.isGoogleEarthWeb(page)) {
			// Cookie consent, sign-in...: the watchdog shows the plot once the user is through. Not for a page too busy
			// to tell its URL (Google Earth Web starting): the outline is tried, and waits for the page if need be
			setState(State.WAITING, plotId, null);
			return;
		}
		String flightUrl = moved ? url : null;
		if (twice) {
			flightUrl = flyTwice(target, !moved, superseded);
			if (flightUrl == null) {
				return; // superseded, or Collect Earth quitting
			}
		}
		// After an in-page move the camera is still flying: the outline waits for it to arrive
		Outline outline = overview ? Outline.DRAWN : injectOverlay(target, flightUrl, superseded);
		if (outline == Outline.SUPERSEDED || superseded.getAsBoolean()) {
			return;
		}
		if (outline == Outline.DRAWN) {
			setState(State.READY, plotId, null);
			// Neighbours sent while the plot was being shown, after its outline read them (setContext leaves the redraw to
			// the watchdog, which may not have started yet)
			redrawIfContextChanged();
		} else if (outline == Outline.PAGE_NOT_READY) {
			// The watchdog draws it once the page is there
			setState(State.WAITING, plotId, null);
		} else {
			outlineFailed(plotId);
		}
	}

	/**
	 * Whether a plot is flown to twice ({@link #flyTwice}): its elevation is not known (Collect Earth never knows it, see
	 * {@link #plotAltitude}), and Google Earth Web flies, which is what tells the ground. Jumping
	 * ({@code gew_fly_animation=false}) it writes nothing, and the plot is shown at once, at the ground learnt nearby.
	 */
	private boolean seeksGround(SimplePlacemarkObject plot) {
		return plot.getElevation() <= 0 && "keep".equals(flyAnimation());
	}

	/**
	 * The first of the two flights to a plot: {@link #GROUND_SEEKING_DISTANCE} above sea level, so that Google Earth Web,
	 * which stops a camera below the ground 10 m above it, writes the altitude of the ground of the plot itself. A ground
	 * remembered from an earlier plot is not used: plots are mostly in places not seen before, and a ground from tens of
	 * kilometres away showed hills black or from too near.
	 */
	String groundSeekingUrl(SimplePlacemarkObject plot) {
		written = new WrittenCamera(0, GROUND_SEEKING_DISTANCE);
		return GoogleEarthWebUrls.cameraUrl(plot.getCoord().getLatitude(), plot.getCoord().getLongitude(), 0,
				GROUND_SEEKING_DISTANCE);
	}

	/** The camera a page is loaded at for a plot flown to twice: {@link #ABOVE_ANY_GROUND_DISTANCE} above sea level. */
	String aboveTheGroundUrl(SimplePlacemarkObject plot) {
		written = new WrittenCamera(0, ABOVE_ANY_GROUND_DISTANCE);
		return GoogleEarthWebUrls.cameraUrl(plot.getCoord().getLatitude(), plot.getCoord().getLongitude(), 0,
				ABOVE_ANY_GROUND_DISTANCE);
	}

	/**
	 * Whether Google Earth Web has written the camera where the first flight ended: until then the URL is the one Collect
	 * Earth sent, which is as near the ground as one stopped short, and would be learnt as ground at sea level.
	 */
	static boolean groundFlightEnded(String href) {
		Double altitude = GoogleEarthWebUrls.cameraAltitude(href);
		Double distance = GoogleEarthWebUrls.cameraDistance(href);
		return altitude != null && distance != null
				&& (altitude != 0 || Math.abs(distance - GROUND_SEEKING_DISTANCE) > 1e-9);
	}

	/**
	 * The second flight to a plot of unknown ground: waits for the first ({@link #groundSeekingUrl}) to stop short of the
	 * ground, for {@link #GROUND_FLIGHT_TIMEOUT_MILLIS} at most, learns the ground there, and flies to the plot aimed at
	 * it (in-page when Google Earth Web follows that, else with a page load). The outline is drawn after this second
	 * flight only: drawn after the first, it showed over a view from 10 m.
	 *
	 * @param afterPageLoad whether a page load ({@link #aboveTheGroundUrl}) took the place of the first flight: it tells
	 *                      nothing of the ground, and the first flight is flown in the page then
	 *
	 * @return the camera URL of the second flight, which the outline waits for when it was in-page, or "" when it was a
	 *         page load; null when {@code superseded} or an interrupt ended it
	 */
	private String flyTwice(SimplePlacemarkObject plot, boolean afterPageLoad, BooleanSupplier superseded) {
		groundSoughtFor = showCount.get();
		if (afterPageLoad) {
			// The page was loaded above the ground (aboveTheGroundUrl): flown down in the page, once Google Earth Web
			// took that camera at the end of its start (a camera sent before it is not followed)
			if (!awaitLoadedCamera(plot, superseded)) {
				return null;
			}
			tab().evaluate(IN_PAGE_NAVIGATION_SCRIPT, groundSeekingUrl(plot));
		}
		long end = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(GROUND_FLIGHT_TIMEOUT_MILLIS);
		boolean learnt = false;
		boolean ended = false;
		while (!ended && System.nanoTime() - end < 0) {
			if (superseded.getAsBoolean()) {
				return null;
			}
			String href = quickPageUrl();
			ended = href != null && GoogleEarthWebUrls.isCameraAt(href, Double.parseDouble(plot.getCoord().getLatitude()),
					Double.parseDouble(plot.getCoord().getLongitude())) && groundFlightEnded(href);
			learnt = ended && learnGroundUnderACameraStoppedShort(href, plot);
			if (!ended && !sleep(CAMERA_BACK_POLL_MILLIS)) {
				return null;
			}
		}
		if (superseded.getAsBoolean()) {
			return null;
		}
		if (learnt) {
			// The watchdog's own correction (aimAtTheGround) is not needed for this plot: it stays for one not told
			groundAimedFor = showCount.get();
		}
		String url = plotUrl(plot, plotDistance(plot));
		if (learnt) {
			logger.info("Google Earth Web: the ground of plot {} is at {} m; flown there again aimed at it", plot.getPlacemarkId(),
					Math.round(plotAltitude(plot)));
		} else {
			logger.info("Google Earth Web did not tell the ground of plot {}{}; flown there again as {}", plot.getPlacemarkId(),
					ended ? " (below sea level?)" : " in time", url);
		}
		if (Boolean.TRUE.equals(inPage.follows())) {
			tab().evaluate(IN_PAGE_NAVIGATION_SCRIPT, url);
			return url;
		}
		if (!loadPage(url, quickPageUrl(), superseded) && superseded.getAsBoolean()) {
			return null;
		}
		inPage.pageLoaded();
		return awaitCameraAt(plot, superseded) ? "" : null;
	}

	/**
	 * Waits for Google Earth Web to take the camera of the page loaded, at the end of its start: the URL with its own
	 * {@code /data=} suffix ({@link GoogleEarthWebUrls#hasPageData}, not the one the page was loaded with), at the plot (on its way it shows the globe). False when superseded.
	 */
	private boolean awaitLoadedCamera(SimplePlacemarkObject plot, BooleanSupplier superseded) {
		double latitude = Double.parseDouble(plot.getCoord().getLatitude());
		double longitude = Double.parseDouble(plot.getCoord().getLongitude());
		long end = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(GROUND_FLIGHT_TIMEOUT_MILLIS);
		while (System.nanoTime() - end < 0) {
			if (superseded.getAsBoolean()) {
				return false;
			}
			String href = quickPageUrl();
			if (GoogleEarthWebUrls.hasPageData(href) && GoogleEarthWebUrls.isCameraAt(href, latitude, longitude)) {
				// a moment for its start to end: a camera sent with the suffix just written was not always followed
				return sleep(LOADED_CAMERA_PAUSE_MILLIS) && !superseded.getAsBoolean();
			}
			if (!sleep(CAMERA_BACK_POLL_MILLIS)) {
				return false;
			}
		}
		return !superseded.getAsBoolean();
	}

	/**
	 * Loads Google Earth Web at a camera URL, with the historical imagery shown unless the user hid it in the page in the
	 * tab ({@link GoogleEarthWebUrls#withImagery}): {@code href} is that page's URL, null when not known.
	 */
	private boolean loadPage(String cameraUrl, String href, BooleanSupplier superseded) {
		return tab().load(GoogleEarthWebUrls.withImagery(cameraUrl, href), false, PAGE_LOAD_TIMEOUT, superseded);
	}

	/** Sleeps; false when interrupted (Collect Earth quitting), the interrupt kept. */
	private static boolean sleep(long millis) {
		try {
			Thread.sleep(millis);
			return true;
		} catch (InterruptedException e) {
			Thread.currentThread().interrupt();
			return false;
		}
	}

	/** The same id at the same place: another plot file (a training set, the person's plots) may reuse the id. */
	static boolean isSamePlot(SimplePlacemarkObject target, SimplePlacemarkObject shown) {
		return shown != null && target.getPlacemarkId() != null && target.getPlacemarkId().equals(shown.getPlacemarkId())
				&& java.util.Objects.equals(target.getCoord(), shown.getCoord());
	}

	/** Already showing this plot in an open tab (e.g. the same plot clicked twice). */
	private boolean isShowing(SimplePlacemarkObject target) {
		SimplePlacemarkObject shown = current;
		try {
			return state == State.READY && isSamePlot(target, shown) && tab().isOpen() && isOnGoogleEarthWeb();
		} catch (TabClosedException e) {
			return false; // shown again, in a new tab
		}
	}

	/**
	 * Moves the loaded page to the plot without reloading it (a reload costs several seconds of WebGL start-up, a reset
	 * of the globe and imagery loading). Google Earth Web appends its {@code /data=} suffix to the URL as soon as it
	 * takes the push, and rewrites the camera once it arrived: see {@link InPageNavigation#isFollowed} for what counts as
	 * followed. Not followed in {@link #IN_PAGE_NAVIGATION_TIMEOUT_MILLIS} from the first read of the URL, the caller
	 * loads the page; given up on for good only after a few such failures that say something (see
	 * {@link InPageNavigation#notFollowed}): not while the tab was hidden (a hidden Google Earth Web may not fly until it
	 * is shown), nor while the worker of the imagery window was opening tabs, which held up every read of the URL.
	 */
	private Move navigateInPage(String url, SimplePlacemarkObject target, BooleanSupplier superseded) {
		try {
			long openings = imageryBrowser.tabOpenings();
			boolean fair = tab().isVisible();
			tab().evaluate(IN_PAGE_NAVIGATION_SCRIPT, url);
			double latitude = Double.parseDouble(target.getCoord().getLatitude());
			double longitude = Double.parseDouble(target.getCoord().getLongitude());
			long now = System.nanoTime();
			long last = now + TimeUnit.MILLISECONDS.toNanos(IN_PAGE_NAVIGATION_MAX_MILLIS);
			// Set by the first read of the URL that the worker answered
			Long end = null;
			while (now - last < 0 && (end == null || now - end < 0)) {
				if (superseded.getAsBoolean()) {
					return Move.SUPERSEDED; // says nothing about Google Earth Web
				}
				Thread.sleep(IN_PAGE_NAVIGATION_POLL_MILLIS);
				fair &= tab().isVisible();
				List<?> page = readProbe();
				now = System.nanoTime();
				if (page == null) {
					continue;
				}
				if (end == null) {
					end = now + TimeUnit.MILLISECONDS.toNanos(IN_PAGE_NAVIGATION_TIMEOUT_MILLIS);
				}
				if (InPageNavigation.isFollowed(url, String.valueOf(page.get(0)), Boolean.TRUE.equals(page.get(1)),
						latitude, longitude)) {
					inPage.followed();
					return Move.MOVED;
				}
			}
			long openingsAfter = imageryBrowser.tabOpenings();
			fair &= end != null && tab().isVisible() && openingsAfter == openings && openings % 2 == 0;
			if (inPage.notFollowed(fair)) {
				logger.info("Google Earth Web does not follow in-page navigation; plots will be loaded with a page load");
			} else {
				logger.info("Google Earth Web did not follow an in-page navigation in time{}; the plot is loaded",
						fair ? "" : " (the tab was hidden or the imagery window busy)");
			}
		} catch (InterruptedException e) {
			Thread.currentThread().interrupt();
		} catch (TabClosedException e) {
			throw e; // for show(), which opens the tab again
		} catch (Exception e) {
			logger.warn("In-page navigation in Google Earth Web failed: {}", e.getMessage());
		}
		return Move.NOT_FOLLOWED;
	}

	/**
	 * The URL of the page and whether Google Earth Web jumps to a camera sent, in one round trip: see
	 * {@link InPageNavigation#isFollowed}. Whether it jumps is decided by {@code GewCamera.jumpsNow} of
	 * {@link #CAMERA_SCRIPT}, as the overlay decides it: from GEW's animation setting, when Collect Earth wrote it, when
	 * the page was loaded and whether GEW was seen flying since. Without that file it is not known, and taken as false.
	 */
	static String inPageProbeScript() {
		String script = inPageProbeScript;
		if (script == null) {
			String camera = cameraScript();
			script = camera == null ? "return [location.href, false];"
					: camera + "\nreturn [location.href, GewCamera.jumpsNow(window)];";
			inPageProbeScript = script;
		}
		return script;
	}

	/**
	 * The script that turns Google Earth Web's fly animation off before its page reads the setting
	 * ({@code gew_fly_animation=false}, see {@link #flyAnimation()}), run before the page's own scripts (a BiDi preload script, see {@code BrowserService#startImageryBrowser}). Written by the overlay
	 * at the first plot, the setting applied only from the next page load on: the first session after it was set, or on
	 * a new computer, waited 2 to 5 s for the camera to fly to each plot. It is {@code GewCamera.settleSetting} of the
	 * overlay, which so finds it written and leaves it as it is, with the time the page started loading: GEW, which
	 * reads it later, jumps ({@code GewCamera.jumpsNow}). A setting the user changed in GEW stays theirs. Only in GEW's
	 * own page, not in its frames nor in the other sources; null when {@link #CAMERA_SCRIPT} cannot be read.
	 */
	static String animationOffPreloadScript() {
		String camera = cameraScript();
		return camera == null ? null
				: "() => { if (location.hostname !== 'earth.google.com' || window !== window.top) return;\n" + camera
						+ "\nGewCamera.settleSetting(window, 'off', Math.floor(performance.timeOrigin)); }";
	}

	/** Google Earth Web's own setting of its menu bar (File, Edit, View...), which View › Hide menu bar writes. */
	static final String MENU_BAR_COLLAPSED_KEY = "earth.ui.isMenuBarCollapsed";

	/**
	 * The script that hides Google Earth Web's menu bar (File, Edit, View...) before its page reads the setting, run
	 * before the page's own scripts as {@link #animationOffPreloadScript()} is: the panel of the plots map and the
	 * imagery are given its height. Only while Google Earth Web has no such setting yet: once the user showed the menu
	 * bar again (the toolbar's arrow, View, Ctrl+Shift+B), Google Earth Web keeps "false", which stays theirs.
	 */
	static String menuBarHiddenPreloadScript() {
		return "() => { if (location.hostname !== 'earth.google.com' || window !== window.top) return;\n"
				+ "try { var s = window.localStorage; if (s.getItem('" + MENU_BAR_COLLAPSED_KEY + "') === null) s.setItem('"
				+ MENU_BAR_COLLAPSED_KEY + "', '\"true\"'); } catch (e) {} }";
	}

	/** {@link #CAMERA_SCRIPT}; null, with a warning, when it cannot be read. */
	private static String cameraScript() {
		try {
			return new String(Files.readAllBytes(Paths.get(System.getProperty("user.dir"), CAMERA_SCRIPT)),
					StandardCharsets.UTF_8);
		} catch (IOException e) {
			LoggerFactory.getLogger(GoogleEarthWebService.class).warn("Google Earth Web: {} could not be read: {}",
					CAMERA_SCRIPT, e.getMessage());
			return null;
		}
	}

	/** The URL of the page and whether Google Earth Web jumps ({@link #inPageProbeScript()}); null when the page did not answer. */
	private List<?> readProbe() {
		try {
			Object page = tab().evaluateWithin(ImageryTab.POLL_SCRIPT_TIMEOUT, inPageProbeScript());
			return page instanceof List && ((List<?>) page).size() == 2 ? (List<?>) page : null;
		} catch (PageScriptException e) {
			return null; // the document being replaced, or too busy: read again
		}
	}

	/**
	 * Waits, after a page load, for the camera in the URL to be back over the plot ({@link #isCameraBackAt}), for
	 * {@link #CAMERA_BACK_TIMEOUT_MILLIS} at most; a page that is not Google Earth Web (consent, sign-in) ends the wait.
	 *
	 * @return false when {@code superseded} ended it, or an interrupt (Collect Earth quitting): nothing is drawn then
	 */
	private boolean awaitCameraAt(SimplePlacemarkObject plot, BooleanSupplier superseded) {
		double latitude = Double.parseDouble(plot.getCoord().getLatitude());
		double longitude = Double.parseDouble(plot.getCoord().getLongitude());
		long end = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(CAMERA_BACK_TIMEOUT_MILLIS);
		while (System.nanoTime() - end < 0) {
			if (superseded.getAsBoolean()) {
				return false;
			}
			String href = quickPageUrl();
			if (superseded.getAsBoolean()) {
				return false;
			}
			if (href != null && (!GoogleEarthWebUrls.isGoogleEarthWeb(href) || isCameraBackAt(href, latitude, longitude))) {
				return true;
			}
			try {
				Thread.sleep(CAMERA_BACK_POLL_MILLIS);
			} catch (InterruptedException e) {
				Thread.currentThread().interrupt();
				return false;
			}
		}
		logger.info("Google Earth Web: the camera was not back at plot {} in time after the page load", plot.getPlacemarkId());
		return true;
	}

	/** Whether the camera in the URL is over the point, and not the globe Google Earth Web shows while it starts. */
	static boolean isCameraBackAt(String href, double latitude, double longitude) {
		Double distance = GoogleEarthWebUrls.cameraDistance(href);
		return GoogleEarthWebUrls.isCameraAt(href, latitude, longitude) && distance != null
				&& distance <= GLOBE_DISTANCE_METERS;
	}

	/**
	 * The URL of the page, read again a few times when the page does not answer (busy starting): null still then. A
	 * null is no reason to take the page for another one.
	 */
	private String readPageUrl() {
		for (int retries = 0;; retries++) {
			String href = pageUrl();
			if (href != null || retries >= PAGE_URL_RETRIES) {
				return href;
			}
			try {
				Thread.sleep(PAGE_URL_RETRY_MILLIS);
			} catch (InterruptedException e) {
				Thread.currentThread().interrupt();
				return null;
			}
		}
	}

	private boolean isOnGoogleEarthWeb() {
		return GoogleEarthWebUrls.isGoogleEarthWeb(pageUrl());
	}

	/**
	 * The URL of the page in the tab, or null when it cannot be read (the page is replacing its
	 * document, the browser is busy). A closed tab is for {@link #show} to deal with.
	 */
	/**
	 * As {@link #pageUrl()}, giving up after {@link ImageryTab#POLL_SCRIPT_TIMEOUT}: for the reads repeated within a
	 * wait of its own limit, which a read of the driver's 8 s would overshoot.
	 */
	private String quickPageUrl() {
		try {
			return String.valueOf(tab().evaluateWithin(ImageryTab.POLL_SCRIPT_TIMEOUT, "return location.href;"));
		} catch (TabClosedException e) {
			throw e;
		} catch (RuntimeException e) {
			return null;
		}
	}

	private String pageUrl() {
		try {
			return tab().currentUrl();
		} catch (TabClosedException e) {
			throw e;
		} catch (RuntimeException e) {
			return null;
		}
	}

	/** Injects the plot outline and the information bar (see javascript_google_earth_web.fmt). */
	private Outline injectOverlay(SimplePlacemarkObject plot) {
		return injectOverlay(plot, null, () -> false);
	}

	/**
	 * The name the outline gives the plot: its id without the keys hidden from the record list, so that a blind quality
	 * control copy ( "105,2" ) is named like a main plot ( "105" ). The whole id when the visible one is not known.
	 */
	static String plotLabel(SimplePlacemarkObject plot) {
		if (plot.getVisiblePlacemarkId() != null) {
			return plot.getVisiblePlacemarkId();
		}
		return plot.getPlacemarkId() == null ? "" : plot.getPlacemarkId();
	}

	/**
	 * Injects the outline only into a document that has a body: Google Earth Web redirects on its way to the app, so a
	 * page that just loaded may be a new document still being built, and the outline would have nowhere to go. That
	 * is waited for a few seconds (with a script that cannot throw), and the template checks it again itself, as the
	 * document may be replaced once more in between. A page not ready is not a fault, and not reported: the watchdog
	 * draws the outline once the page is there.
	 *
	 * @param flightUrl camera URL Google Earth Web was just sent flying to in-page: nothing is drawn before it
	 *                  arrives, or the plot would show over the moving imagery. Null when the camera is there.
	 * @param superseded whether a newer plot waits (see {@link #isSuperseded()}): nothing is drawn then
	 */
	private Outline injectOverlay(SimplePlacemarkObject plot, String flightUrl, BooleanSupplier superseded) {
		try {
			if (!tab().waitUntil(BODY_READY_SCRIPT, BODY_READY_TIMEOUT, superseded)) {
				if (superseded.getAsBoolean()) {
					return Outline.SUPERSEDED;
				}
				logger.warn("Google Earth Web: the page has no body yet, the plot outline is drawn later");
				return Outline.PAGE_NOT_READY;
			}
			Map<String, Object> data = geolocalizeMapService.getPlacemarkData(plot);
			data.put("plotId", plot.getPlacemarkId() == null ? "" : plot.getPlacemarkId());
			data.put("plotLabel", plotLabel(plot));
			data.put("plotUrl", topDownUrl(plot));
			data.put("inPageNavigation", String.valueOf(inPage.follows()));
			data.put("flightUrl", flightUrl == null ? "" : flightUrl);
			data.put("flyAnimation", flyAnimation());
			// The sample points numbered as the rows of a questions' table per point, as on the plots map
			data.put("samplePointNumbers", String.valueOf(localPropertiesService.isSamplePointNumbers()));
			Map<String, String> labels = new LinkedHashMap<>();
			for (String key : LABEL_KEYS) {
				labels.put(key, Messages.getString("GoogleEarthWeb." + key));
			}
			data.put("labels", labels);
			Context neighbours = context;
			data.put("neighboursJson", plot.getPlacemarkId() != null && plot.getPlacemarkId().equals(neighbours.plotId) ? neighbours.json : "[]");
			String script = browserService.processJavascriptTemplate(data, OVERLAY_TEMPLATE);
			if (script == null) {
				return Outline.FAILED;
			}
			if (superseded.getAsBoolean()) {
				return Outline.SUPERSEDED;
			}
			// First, as the outline is drawn beside it
			syncPanel();
			if (OVERLAY_NO_BODY.equals(tab().evaluate(script))) {
				logger.warn("Google Earth Web: the page was replaced by one with no body yet, the plot outline is drawn later");
				return Outline.PAGE_NOT_READY;
			}
			drawnContext = neighbours;
			return Outline.DRAWN;
		} catch (TabClosedException e) {
			throw e;
		} catch (PageScriptException e) {
			if (!e.isFault()) {
				logger.warn("Google Earth Web: the page was being replaced or busy, the plot outline is drawn later");
				return Outline.PAGE_NOT_READY;
			}
			// Reported to Sentry by ImageryBrowser already
			logger.warn("Could not draw the plot outline in Google Earth Web: {}", e.getMessage());
			return Outline.FAILED;
		} catch (Exception e) {
			logger.warn("Could not draw the plot outline in Google Earth Web", e);
			return Outline.FAILED;
		}
	}

	/**
	 * Shows the plots map in a panel on the left of the page (see javascript_plots_map_panel.fmt): with the outline, as
	 * a page loaded anew lost both. A failure leaves Google Earth Web as it is, and the watchdog tries again.
	 */
	private void syncPanel() {
		String url = panelUrl();
		try {
			String script = panelScript;
			if (script == null) {
				script = browserService.processJavascriptTemplate(new HashMap<>(), PANEL_TEMPLATE);
				if (script == null) {
					return;
				}
				panelScript = script;
			}
			Object result = tab().evaluateIfOpen(script, url, panelTitle());
			if (!"no_body".equals(result)) {
				panelShown = url;
			}
			if ("shown".equals(result)) {
				markWindowsSoon(); // the page has another title, and its window another icon
			}
		} catch (TabClosedException e) {
			throw e;
		} catch (Exception e) {
			logger.warn("Google Earth Web: the plots map panel could not be shown: {}", e.getMessage());
		}
	}

	/**
	 * The title Google Earth Web's page keeps while the plots map is in its panel: the name of the survey loaded, then
	 * the mark that gives its window the icon of Collect Earth ({@link BrowserService#plotsInGoogleEarthWebTitle}).
	 * Without the name when it cannot be had.
	 */
	private String panelTitle() {
		String name = null;
		try {
			CollectSurvey survey = earthSurveyService == null ? null : earthSurveyService.getCollectSurvey();
			if (survey != null) {
				name = EarthSurveyService.projectName(survey,
						localPropertiesService.getUiLanguage().getLocale().getLanguage());
			}
		} catch (Exception e) {
			logger.warn("Google Earth Web: the name of the survey for the title of the page: {}", e.getMessage());
		}
		return BrowserService.plotsInGoogleEarthWebTitle(name);
	}

	/** The address of the plots map for the panel. */
	private String panelUrl() {
		return BrowserService.leafletMapUrl(ServerController.getHostAddress(localPropertiesService.getHost(),
				localPropertiesService.getLocalPort()));
	}

	/**
	 * Gives the windows of the imagery browser their icons again once Chrome took the new title of the page as the one
	 * of its window, which it does on its own time; on a thread of its own, not to hold up the watchdog.
	 */
	private void markWindowsSoon() {
		Thread mark = new Thread(() -> {
			try {
				Thread.sleep(WINDOW_TITLE_DELAY_MILLIS);
			} catch (InterruptedException e) {
				Thread.currentThread().interrupt();
				return;
			}
			browserService.markImageryWindows();
		}, "Imagery window icons");
		mark.setDaemon(true);
		mark.start();
	}

	// ---------- watchdog ----------

	private synchronized void startWatchdog() {
		if (watchdog != null) {
			return;
		}
		watchdog = Executors.newSingleThreadScheduledExecutor(r -> {
			Thread t = new Thread(r, "Google Earth Web watchdog");
			t.setDaemon(true);
			return t;
		});
		watchdog.scheduleWithFixedDelay(this::checkWindow, WATCHDOG_PERIOD_MILLIS, WATCHDOG_PERIOD_MILLIS, TimeUnit.MILLISECONDS);
	}

	/**
	 * Every 0.5 s while the tab shows a plot or waits for the user: notices a tab or window closed
	 * by the user (CLOSED, so the map offers to reopen it), tracks where the camera looks (the
	 * map follows it), shows the plot once Google lets the user through (WAITING -> READY) and
	 * re-draws the outline when the page lost it (F5, a page load from the information bar), or
	 * could not take it (see {@link #retryOutline()}). Nothing of that while another tab is shown: see the class comment. Whether the tab is open
	 * and visible is known without asking the browser, so a hidden tab costs only a trivial command
	 * every 10 s, to notice the whole window being closed (see {@link #checkStillThere()}).
	 */
	private void checkWindow() {
		if (state == State.ERROR) {
			retryOutline();
			return;
		}
		if (state != State.READY && state != State.WAITING) {
			return;
		}
		synchronized (lock) {
			if (state != State.READY && state != State.WAITING) {
				return;
			}
			if (!tab().isOpen()) {
				closed();
				return;
			}
			if (!tab().isVisible()) {
				checkStillThere();
				return;
			}
			hiddenTicks = 0;
			if (System.nanoTime() - busyUntilNanos < 0) {
				return; // the page was too busy to answer just now: not asked again for a while
			}
			try {
				// Never starts a browser: a window closed since the check above is seen as closed
				List<?> page = (List<?>) tab().evaluateIfOpen(PAGE_STATE_SCRIPT);
				String href = String.valueOf(page.get(0));
				boolean armed = Boolean.TRUE.equals(page.get(3));
				SimplePlacemarkObject plot = current;
				String plotId = plot == null ? null : plot.getPlacemarkId();
				if (!GoogleEarthWebUrls.isGoogleEarthWeb(href)) {
					view = null;
					if (state == State.READY) {
						setState(State.WAITING, plotId, null);
					}
					return;
				}
				learnGroundAltitude(href);
				if (state == State.READY && plot != null && aimAtTheGround(href, plot)) {
					return;
				}
				if (!panelUrl().equals(panelShown) || !Boolean.TRUE.equals(page.get(4))) {
					// the page lost the panel: a window opened again, a page loaded anew
					syncPanel();
				}
				double[] camera = GoogleEarthWebUrls.cameraPosition(href);
				view = GoogleEarthWebUrls.cameraView(href, ((Number) page.get(1)).doubleValue(), ((Number) page.get(2)).doubleValue(),
						camera == null ? null : groundAltitudeNear(camera[0], camera[1]));
				if (state == State.WAITING) {
					// A plot clicked meanwhile takes the lock at once, not after this one's page loads
					BooleanSupplier superseded = this::isSuperseded;
					String flightUrl = null;
					if (plot != null && seeksGround(plot) && inPage.worthTrying() && groundSoughtFor != showCount.get()) {
						// The first plot after a start mostly comes this way (the page was not Google Earth Web yet when
						// it was shown): flown to twice as well (see flyTwice)
						if (!loadPage(aboveTheGroundUrl(plot), href, superseded) && superseded.getAsBoolean()) {
							return;
						}
						inPage.pageLoaded();
						flightUrl = awaitCameraAt(plot, superseded) ? flyTwice(plot, true, superseded) : null;
						if (flightUrl != null && flightUrl.isEmpty()) {
							flightUrl = null;
						}
					} else if (plot != null && !GoogleEarthWebUrls.isCameraAt(href, Double.parseDouble(plot.getCoord().getLatitude()),
							Double.parseDouble(plot.getCoord().getLongitude()))) {
						// Through consent / sign-in: Google may have dropped the camera position
						if (!loadPage(plotUrl(plot, plotDistance(plot)), href, superseded)
								&& superseded.getAsBoolean()) {
							return;
						}
					}
					if (plot == null || injectOverlay(plot, flightUrl, superseded) == Outline.DRAWN) {
						setState(State.READY, plotId, null);
					}
				} else if (plot != null && (!armed || contextChangedFor(plot))) {
					injectOverlay(plot);
				}
			} catch (TabClosedException e) {
				closed();
			} catch (PageScriptException e) {
				if (e.isPageBusy()) {
					// Google Earth Web starting: each check would hold up the imagery window for as long again
					busyUntilNanos = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(BUSY_PAGE_PAUSE_MILLIS);
				}
				logger.debug("Google Earth Web watchdog check failed", e);
			} catch (Exception e) {
				logger.debug("Google Earth Web watchdog check failed", e);
			}
		}
	}

	/**
	 * A plot of no known elevation, with no ground learnt near it, is flown to aimed at sea level. Over hills Google Earth
	 * Web then stops the camera as near to the ground as it lets it (10 m), and writes the distance cut short, with the
	 * altitude of the ground or the one it was given: the plot fills the window many times over, and only its central
	 * sample point is left in view, looking like the plot without its sample points. The ground is learnt, and the plot
	 * flown to again aimed at it. Once per plot shown, and only for a camera still exactly over the point Collect Earth
	 * sent it to (a zoom of the user moves it towards the pointer). Holding {@link #lock}.
	 *
	 * @return whether the camera was sent to the plot again
	 */
	private boolean aimAtTheGround(String href, SimplePlacemarkObject plot) {
		long shown = showCount.get();
		if (groundAimedFor == shown || !learnGroundUnderACameraStoppedShort(href, plot)) {
			return false;
		}
		groundAimedFor = shown;
		String url = plotUrl(plot, plotDistance(plot));
		logger.info("Google Earth Web stopped the camera {} m from the ground of plot {}: flown there again aimed at {} m",
				Math.round(GoogleEarthWebUrls.cameraDistance(href)), plot.getPlacemarkId(), Math.round(plotAltitude(plot)));
		if (Boolean.TRUE.equals(inPage.follows())) {
			// The overlay hides until the camera has flown there
			tab().evaluate(CAMERA_MOVE_SCRIPT, url);
		} else {
			BooleanSupplier superseded = this::isSuperseded;
			if (loadPage(url, quickPageUrl(), superseded) || !superseded.getAsBoolean()) {
				injectOverlay(plot, null, superseded);
			}
		}
		return true;
	}

	/**
	 * Learns the ground under the plot from a camera Collect Earth sent to it that Google Earth Web stopped short of the
	 * distance (see {@link #aimAtTheGround}): the altitude Google Earth Web aimed it at, or, when it kept the one it was
	 * given, where the camera would have been. False, learning nothing, for any other.
	 */
	boolean learnGroundUnderACameraStoppedShort(String href, SimplePlacemarkObject plot) {
		Double altitude = GoogleEarthWebUrls.cameraAltitude(href);
		Double distance = GoogleEarthWebUrls.cameraDistance(href);
		double[] camera = GoogleEarthWebUrls.cameraPosition(href);
		// A camera of no distance is the end of a page loaded at the first flight's camera, not the ground
		if (altitude == null || distance == null || camera == null || distance > STOPPED_SHORT_METERS || distance < 0.5) {
			return false;
		}
		double latitude = Double.parseDouble(plot.getCoord().getLatitude());
		double longitude = Double.parseDouble(plot.getCoord().getLongitude());
		// The URLs carry 8 decimals: still the point sent, not one the user zoomed towards
		if (Math.abs(camera[0] - latitude) > EXACT_DEGREES || Math.abs(camera[1] - longitude) > EXACT_DEGREES) {
			return false;
		}
		WrittenCamera last = written;
		learnGround(latitude, longitude,
				last != null && isAbout(altitude, last.altitude) ? altitude + last.distance - distance : altitude);
		return true;
	}

	/**
	 * The outline of the plot shown could not be drawn (ERROR, {@link #MESSAGE_OUTLINE_FAILED}): drawn again every
	 * {@link #OUTLINE_RETRY_MILLIS}, {@link #OUTLINE_RETRIES} times at most, while the tab is visible and on Google Earth
	 * Web. A failure can be passing (a page busy in a way that is not known as such, a document replaced as the script
	 * ran), and the camera is on the plot: without this, the plot stayed without its outline until the next one. The
	 * state stays ERROR meanwhile rather than WAITING, which tells the plots map that Google waits for the user, and
	 * would hide a fault that does not pass; a fault is reported to Sentry once per session (see ImageryErrorReporter).
	 * On the watchdog's thread.
	 */
	private void retryOutline() {
		synchronized (lock) {
			SimplePlacemarkObject plot = current;
			if (state != State.ERROR || !MESSAGE_OUTLINE_FAILED.equals(stateMessage) || plot == null
					|| outlineRetriesLeft <= 0 || System.nanoTime() - nextOutlineRetryNanos < 0) {
				return;
			}
			try {
				if (!tab().isOpen()) {
					closed();
					return;
				}
				if (!tab().isVisible()) {
					return; // see the class comment; tried once it is shown
				}
				outlineRetriesLeft--;
				nextOutlineRetryNanos = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(OUTLINE_RETRY_MILLIS);
				if (!isOnGoogleEarthWeb()) {
					return; // the user loaded another page meanwhile
				}
				Outline outline = injectOverlay(plot);
				if (outline == Outline.DRAWN) {
					setState(State.READY, plot.getPlacemarkId(), null);
					redrawIfContextChanged();
				} else if (outline == Outline.PAGE_NOT_READY) {
					// The watchdog draws it once the page is there
					setState(State.WAITING, plot.getPlacemarkId(), null);
				}
			} catch (TabClosedException e) {
				closed();
			} catch (RuntimeException e) {
				logger.debug("Google Earth Web: the plot outline could not be drawn again", e);
			}
		}
	}

	/** The outline failed while the plot was shown: see {@link #retryOutline()}. Holding {@link #lock}. */
	private void outlineFailed(String plotId) {
		outlineRetriesLeft = OUTLINE_RETRIES;
		nextOutlineRetryNanos = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(OUTLINE_RETRY_MILLIS);
		setState(State.ERROR, plotId, MESSAGE_OUTLINE_FAILED);
	}

	/**
	 * While the tab is hidden, every {@link #HIDDEN_LIVENESS_CHECK_TICKS} checks: sends the browser a trivial command,
	 * which fails with {@link TabClosedException} when the user closed the whole window from another tab. That sends
	 * no event, so the tab still looks open; without asking, Google Earth Web would stay READY and the plots map would
	 * not offer to open it again until the next plot. Called holding {@link #lock}, on the watchdog's thread.
	 */
	private void checkStillThere() {
		if (++hiddenTicks < HIDDEN_LIVENESS_CHECK_TICKS) {
			return;
		}
		hiddenTicks = 0;
		try {
			// Asking with a command that opens the tab would start a new window to find out that the last one closed
			tab().evaluateIfOpen(LIVENESS_SCRIPT);
		} catch (TabClosedException e) {
			logger.warn("Google Earth Web: {}", e.getMessage());
			closed();
		} catch (RuntimeException e) {
			logger.debug("Google Earth Web: the hidden tab did not answer", e);
		}
	}

	/** The user closed the tab or the window: the plots map offers to open it again. */
	private void closed() {
		current = null;
		view = null;
		setState(State.CLOSED, null, null);
	}

	/**
	 * The tab is shown again: see {@link #listenToTheImageryWindow()}. On the watchdog's thread. A plot shown while this
	 * waited for {@link #lock} drew its own outline and flew the camera to itself: then neither the outline is redrawn
	 * nor the camera move kept while hidden applied, which would move the camera away from the new plot.
	 */
	private void shown() {
		long shownAt = showCount.get();
		try {
			synchronized (lock) {
				if (showCount.get() != shownAt) {
					return;
				}
				SimplePlacemarkObject plot = current;
				if (state == State.READY && plot != null && tab().isOpen()) {
					injectOverlay(plot);
				}
			}
			double[] camera = cameraWhileHidden.getAndSet(null);
			if (camera != null && canMoveCamera()) {
				moveCamera(camera[0], camera[1], camera[2], shownAt);
			}
		} catch (TabClosedException e) {
			// closed right after it was shown: the watchdog sees it
		} catch (RuntimeException e) {
			logger.warn("Google Earth Web: could not redraw the plot after its tab was shown: {}", e.getMessage());
		}
	}

	// ---------- helpers ----------

	/**
	 * Camera URL of a plot, aimed at the ground: at the elevation of the plot, or else at the ground
	 * altitude learnt nearby. Aimed at sea level over hills the camera is hundreds of metres nearer
	 * to the ground than the distance says, and the plot fills the window.
	 */
	String plotUrl(SimplePlacemarkObject plot, int distance) {
		int altitude = plotAltitude(plot);
		written = new WrittenCamera(altitude, distance);
		return GoogleEarthWebUrls.cameraUrl(plot.getCoord().getLatitude(), plot.getCoord().getLongitude(), altitude,
				distance);
	}

	/**
	 * The top-down view of the plot that the overlay's button loads (see javascript_google_earth_web.fmt). Not loaded
	 * now, so it leaves {@link #written} alone: the outline is drawn again after a camera move, and the altitude
	 * of that move would then be learnt as ground. Its own altitude is not learnt either, once the button loads it.
	 */
	String topDownUrl(SimplePlacemarkObject plot) {
		int altitude = plotAltitude(plot);
		topDownAltitude = (double) altitude;
		return GoogleEarthWebUrls.cameraUrl(plot.getCoord().getLatitude(), plot.getCoord().getLongitude(), altitude,
				plotDistance(plot));
	}

	/**
	 * The camera distance that makes the plot fill the same share of the view whatever its size (see
	 * {@link GoogleEarthWebUrls#plotDistance}), from its outline, which {@link PlotImageryService} has the KML generator
	 * fill before showing it. The share can be set in earth.properties ({@code gew_plot_view_share}).
	 */
	int plotDistance(SimplePlacemarkObject plot) {
		return GoogleEarthWebUrls.plotDistance(plot,
				localPropertiesService == null ? null : localPropertiesService.getValue(EarthProperty.GEW_PLOT_VIEW_SHARE));
	}

	/**
	 * Whether Collect Earth leaves Google Earth Web's fly animation setting as it is ("keep", the default), or turns it
	 * off ("off", {@code gew_fly_animation=false} in earth.properties), so that its camera jumps to each plot and the
	 * plot is drawn about 0.6 s after it was chosen, instead of 1.5 s and more (see
	 * javascript_google_earth_web_camera.js). Jumping is for surveys whose ground is known: flying, GEW stops a camera
	 * aimed below the ground short of it and writes where, which tells Collect Earth the ground
	 * ({@link #learnGroundUnderACameraStoppedShort}); jumping, it writes nothing, and a plot higher than the camera
	 * distance, aimed at sea level as plots of no known ground are, is seen from under the ground: black.
	 */
	String flyAnimation() {
		return flyAnimation(localPropertiesService == null ? null : localPropertiesService.getValue(EarthProperty.GEW_FLY_ANIMATION));
	}

	/** {@link #flyAnimation()} from the value of {@code gew_fly_animation}, null when not set. */
	static String flyAnimation(String value) {
		return value != null && "false".equalsIgnoreCase(value.trim()) ? "off" : "keep";
	}

	/** The altitude a camera URL of the plot aims at: its elevation, or else the ground learnt nearby, or else 0. */
	private int plotAltitude(SimplePlacemarkObject plot) {
		int altitude = plot.getElevation();
		if (altitude <= 0) {
			try {
				altitude = (int) Math.round(altitudeAt(Double.parseDouble(plot.getCoord().getLatitude()),
						Double.parseDouble(plot.getCoord().getLongitude()), 0));
			} catch (NumberFormatException e) {
				altitude = 0;
			}
		}
		return altitude;
	}

	/**
	 * The camera URL that moves Google Earth Web from {@code href} to where the plots map looks, aimed at the ground: the
	 * distance is then the height above it, as the map assumes. Its altitude is written, so not learnt.
	 */
	String movedCameraUrl(String href, double latitude, double longitude, double heightMeters) {
		Double current = GoogleEarthWebUrls.cameraAltitude(href);
		double altitude = Math.round(altitudeAt(latitude, longitude, current == null ? 0 : current));
		String url = GoogleEarthWebUrls.movedCameraUrl(href, latitude, longitude, heightMeters, altitude);
		Double distance = GoogleEarthWebUrls.cameraDistance(url);
		written = new WrittenCamera(altitude, distance == null ? GoogleEarthWebUrls.PLOT_DISTANCE : distance);
		return url;
	}

	private double altitudeAt(double latitude, double longitude, double fallback) {
		Double ground = groundAltitudeNear(latitude, longitude);
		return ground == null ? fallback : ground;
	}

	/** The ground learnt nearest the point, if one is within {@link #GROUND_ALTITUDE_RANGE_METERS}; else null. */
	Double groundAltitudeNear(double latitude, double longitude) {
		LearntGround nearest = null;
		double nearestMetres = GROUND_ALTITUDE_RANGE_METERS;
		for (LearntGround ground : grounds) {
			double metres = ground.metresTo(latitude, longitude);
			if (metres <= nearestMetres) {
				nearest = ground;
				nearestMetres = metres;
			}
		}
		return nearest == null ? null : nearest.altitude;
	}

	/** Remembers the ground at a place, replacing one learnt at the same place: see {@link #grounds}. */
	private void learnGround(double latitude, double longitude, double altitude) {
		synchronized (grounds) {
			grounds.removeIf(ground -> ground.metresTo(latitude, longitude) <= SAME_GROUND_METERS);
			grounds.addFirst(new LearntGround(latitude, longitude, altitude));
			while (grounds.size() > GROUNDS_KEPT) {
				grounds.pollLast();
			}
		}
	}

	/**
	 * Once the user moved it, Google Earth Web aims the camera at the ground and writes its altitude.
	 * After a flight Collect Earth asked for it keeps the altitude it was given, which is not learnt:
	 * a guess would otherwise be carried from plot to plot. Nor the altitude of the overlay's top-down view, which the
	 * user loads with its button.
	 */
	void learnGroundAltitude(String href) {
		Double altitude = GoogleEarthWebUrls.cameraAltitude(href);
		double[] camera = GoogleEarthWebUrls.cameraPosition(href);
		if (altitude != null && camera != null && !isAbout(altitude, writtenAltitude()) && !isAbout(altitude, topDownAltitude)) {
			learnGround(camera[0], camera[1], altitude);
		}
	}

	private Double writtenAltitude() {
		WrittenCamera last = written;
		return last == null ? null : last.altitude;
	}

	private static boolean isAbout(double altitude, Double written) {
		return written != null && Math.abs(altitude - written) <= 0.5;
	}

	void setState(State newState, String plotId, String message) {
		synchronized (stateChanged) {
			stateSelection = shownSelection;
			state = newState;
			statePlotId = plotId;
			stateMessage = message;
			stateChanged.notifyAll();
		}
	}
}
