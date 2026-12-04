package org.openforis.collect.earth.app.service;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import io.sentry.Sentry;
import io.sentry.SentryEvent;
import io.sentry.SentryLevel;
import io.sentry.protocol.Mechanism;
import io.sentry.protocol.SentryException;
import io.sentry.protocol.SentryStackFrame;
import io.sentry.protocol.SentryStackTrace;

/**
 * Sends to Sentry the errors of Collect Earth's own web pages (the plots map, the form, the waiting page), which the
 * pages post to {@code /api/client-errors} (errorReports.ts): an error a page did not catch, a promise nobody waited
 * for, a part of a page that failed to draw. Sentry gets them as JavaScript errors, with their stack, in the project
 * of the rest of Collect Earth.
 * <ul>
 * <li>Not through the log: an ERROR there opens the error dialog and is sent by the log's Sentry appender as a Java
 * error. A warning is logged instead.</li>
 * <li>Each error (page, type, message, first frame) is sent once per session, and {@value #MOST_PER_SESSION} at most
 * in all, so a page failing in a loop cannot use up the quota of the error reports.</li>
 * <li>Texts are cut to a size: a page sends what it wants.</li>
 * </ul>
 */
@Component
public class PageErrorReporter {

	/** The most errors sent in one session of Collect Earth */
	static final int MOST_PER_SESSION = 30;
	static final int MESSAGE_LENGTH = 1000;
	static final int STACK_LENGTH = 16_000;
	static final int SHORT_LENGTH = 200;
	/** The frames of a stack kept at most */
	static final int MOST_FRAMES = 50;

	/** The pages, and what went wrong, as the pages say it: anything else is "other" */
	static final Set<String> PAGES = Set.of("map", "form", "waiting", "other");
	static final Set<String> KINDS = Set.of("error", "rejection", "render", "other");

	/** What a page sends. */
	public static class PageError {
		/** map, form or waiting */
		public String page;
		/** error (not caught), rejection (a promise nobody waited for), render (a part of the page that failed to draw) */
		public String kind;
		/** The error's name: TypeError, ApiError... */
		public String name;
		public String message;
		public String stack;
		/** For a render error, the components it happened in */
		public String componentStack;
		/** The address of the page, without its query */
		public String path;
	}

	private final Logger logger = LoggerFactory.getLogger(PageErrorReporter.class);
	private final Set<String> reported = ConcurrentHashMap.newKeySet();
	private final AtomicInteger sent = new AtomicInteger();

	/**
	 * Logs the error as a warning and sends it to Sentry, the first time it happens in this session.
	 *
	 * @return whether it was sent
	 */
	public boolean report(PageError error) {
		if (error == null) {
			return false;
		}
		String page = oneOf(error.page, PAGES);
		String kind = oneOf(error.kind, KINDS);
		String name = cut(error.name, SHORT_LENGTH, "Error");
		String message = cut(error.message, MESSAGE_LENGTH, "");
		String stack = cut(error.stack, STACK_LENGTH, "");
		List<SentryStackFrame> frames = framesOf(stack);
		String place = frames.isEmpty() ? "" : placeOf(frames.get(frames.size() - 1));
		String key = page + "|" + kind + "|" + name + "|" + message + "|" + place;
		if (!reported.add(key)) {
			logger.warn("Page {}: {} {}: {} (again)", page, kind, name, message); //$NON-NLS-1$
			return false;
		}
		if (sent.incrementAndGet() > MOST_PER_SESSION) {
			logger.warn("Page {}: {} {}: {} (not sent: {} page errors were sent in this session already)", page, kind, //$NON-NLS-1$
					name, message, MOST_PER_SESSION);
			return false;
		}
		logger.warn("Page {}: {} {}: {}{}", page, kind, name, message, stack.isEmpty() ? "" : "\n" + stack); //$NON-NLS-1$ //$NON-NLS-2$ //$NON-NLS-3$
		send(eventOf(page, kind, name, message, frames, cut(error.componentStack, STACK_LENGTH, ""), cut(error.path, SHORT_LENGTH, "")));
		return true;
	}

	/** Overridden by the tests. */
	void send(SentryEvent event) {
		Sentry.captureEvent(event);
	}

	static SentryEvent eventOf(String page, String kind, String name, String message, List<SentryStackFrame> frames,
			String componentStack, String path) {
		SentryException exception = new SentryException();
		exception.setType(name);
		exception.setValue(message);
		if (!frames.isEmpty()) {
			exception.setStacktrace(new SentryStackTrace(frames));
		}
		Mechanism mechanism = new Mechanism();
		mechanism.setType("page." + kind); //$NON-NLS-1$
		mechanism.setHandled("render".equals(kind)); //$NON-NLS-1$
		exception.setMechanism(mechanism);

		SentryEvent event = new SentryEvent();
		event.setLevel(SentryLevel.ERROR);
		event.setPlatform("javascript"); //$NON-NLS-1$
		event.setLogger("page." + page); //$NON-NLS-1$
		event.setExceptions(Collections.singletonList(exception));
		event.setTag("app", "desktop-page"); //$NON-NLS-1$ //$NON-NLS-2$
		event.setTag("page", page); //$NON-NLS-1$
		event.setTag("page.error", kind); //$NON-NLS-1$
		if (!path.isEmpty()) {
			event.setExtra("path", path); //$NON-NLS-1$
		}
		if (!componentStack.isEmpty()) {
			event.setExtra("componentStack", componentStack); //$NON-NLS-1$
		}
		return event;
	}

	// Chrome and Edge: "    at fn (http://127.0.0.1:8028/earth/map/assets/map-1a2b.js:1:2345)" or "    at http://...:1:2"
	private static final Pattern V8_FRAME = Pattern.compile("^\\s*at (?:(.+?) \\()?(.+?):(\\d+):(\\d+)\\)?\\s*$"); //$NON-NLS-1$
	// Firefox and Safari: "fn@http://127.0.0.1:8028/earth/map/assets/map-1a2b.js:1:2345"
	private static final Pattern GECKO_FRAME = Pattern.compile("^\\s*(.*?)@(.+?):(\\d+):(\\d+)\\s*$"); //$NON-NLS-1$
	// The address of Collect Earth's own server: kept out of the file names, so the same error groups on every computer
	private static final Pattern OWN_ORIGIN = Pattern.compile("^https?://(?:localhost|127\\.0\\.0\\.1|\\[::1\\])(?::\\d+)?"); //$NON-NLS-1$

	/** The frames of a JavaScript stack, the oldest call first (as Sentry wants them). Lines that are not frames are left out. */
	static List<SentryStackFrame> framesOf(String stack) {
		List<SentryStackFrame> frames = new ArrayList<>();
		if (stack == null) {
			return frames;
		}
		for (String line : stack.split("\n")) { //$NON-NLS-1$
			Matcher m = V8_FRAME.matcher(line);
			if (!m.matches()) {
				m = GECKO_FRAME.matcher(line);
				if (!m.matches()) {
					continue;
				}
			}
			String file = m.group(2);
			SentryStackFrame frame = new SentryStackFrame();
			String function = m.group(1);
			frame.setFunction(function == null || function.isEmpty() ? "?" : function.trim()); //$NON-NLS-1$
			frame.setAbsPath(file);
			frame.setFilename(OWN_ORIGIN.matcher(file).replaceFirst("")); //$NON-NLS-1$
			try {
				frame.setLineno(Integer.valueOf(m.group(3)));
				frame.setColno(Integer.valueOf(m.group(4)));
			} catch (NumberFormatException e) {
				// a number too long for an int: the frame without it
			}
			frame.setInApp(OWN_ORIGIN.matcher(file).find());
			frame.setPlatform("javascript"); //$NON-NLS-1$
			frames.add(frame);
			if (frames.size() >= MOST_FRAMES) {
				break;
			}
		}
		Collections.reverse(frames);
		return frames;
	}

	private static String placeOf(SentryStackFrame frame) {
		return frame.getFilename() + ":" + frame.getLineno() + ":" + frame.getColno(); //$NON-NLS-1$ //$NON-NLS-2$
	}

	static String oneOf(String value, Set<String> known) {
		return value != null && known.contains(value) ? value : "other"; //$NON-NLS-1$
	}

	static String cut(String value, int length, String otherwise) {
		if (value == null || value.isEmpty()) {
			return otherwise;
		}
		return value.length() > length ? value.substring(0, length) + "…" : value; //$NON-NLS-1$
	}

	/** For the tests: forget what was sent. */
	void reset() {
		reported.clear();
		sent.set(0);
	}

	/** For the tests. */
	int sentCount() {
		return Math.min(sent.get(), MOST_PER_SESSION);
	}
}
