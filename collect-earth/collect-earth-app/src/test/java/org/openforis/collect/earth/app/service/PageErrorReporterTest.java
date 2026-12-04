package org.openforis.collect.earth.app.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.ArrayList;
import java.util.List;

import org.junit.jupiter.api.Test;
import org.openforis.collect.earth.app.service.PageErrorReporter.PageError;

import io.sentry.SentryEvent;
import io.sentry.protocol.SentryException;
import io.sentry.protocol.SentryStackFrame;

public class PageErrorReporterTest {

	private final List<SentryEvent> sent = new ArrayList<>();
	private final PageErrorReporter reporter = new PageErrorReporter() {
		@Override
		void send(SentryEvent event) {
			sent.add(event);
		}
	};

	private static PageError error(String page, String kind, String name, String message, String stack) {
		PageError e = new PageError();
		e.page = page;
		e.kind = kind;
		e.name = name;
		e.message = message;
		e.stack = stack;
		return e;
	}

	private static final String CHROME = "TypeError: Cannot read properties of undefined (reading 'id')\n"
			+ "    at PlotList (http://127.0.0.1:8028/earth/map/assets/map-1a2b.js:12:3456)\n"
			+ "    at renderWithHooks (http://127.0.0.1:8028/earth/map/assets/chunk-9z.js:1:200)\n"
			+ "    at http://127.0.0.1:8028/earth/map/assets/chunk-9z.js:2:10";

	@Test
	public void aPageErrorBecomesAJavaScriptEventWithItsStackTheOldestCallFirst() {
		PageError e = error("map", "render", "TypeError", "Cannot read properties of undefined (reading 'id')", CHROME);
		e.componentStack = "\n    at PlotList\n    at App";
		e.path = "/earth/map";
		assertTrue(reporter.report(e));
		SentryEvent event = sent.get(0);
		assertEquals("javascript", event.getPlatform());
		assertEquals("desktop-page", event.getTag("app"));
		assertEquals("map", event.getTag("page"));
		assertEquals("render", event.getTag("page.error"));
		assertEquals("/earth/map", event.getExtra("path"));
		assertEquals("\n    at PlotList\n    at App", event.getExtra("componentStack"));
		SentryException exception = event.getExceptions().get(0);
		assertEquals("TypeError", exception.getType());
		assertEquals("page.render", exception.getMechanism().getType());
		assertTrue(exception.getMechanism().isHandled());
		List<SentryStackFrame> frames = exception.getStacktrace().getFrames();
		assertEquals(3, frames.size());
		// the oldest call first; the file without the computer's address, so the same error groups everywhere
		assertEquals("?", frames.get(0).getFunction());
		SentryStackFrame top = frames.get(2);
		assertEquals("PlotList", top.getFunction());
		assertEquals("/earth/map/assets/map-1a2b.js", top.getFilename());
		assertEquals("http://127.0.0.1:8028/earth/map/assets/map-1a2b.js", top.getAbsPath());
		assertEquals(Integer.valueOf(12), top.getLineno());
		assertEquals(Integer.valueOf(3456), top.getColno());
		assertTrue(top.isInApp());
	}

	@Test
	public void firefoxStacksAreReadToo() {
		List<SentryStackFrame> frames = PageErrorReporter
				.framesOf("save@http://localhost:8028/earth/form/assets/form-1.js:3:40\n@http://localhost:8028/earth/form/assets/form-1.js:9:1\n");
		assertEquals(2, frames.size());
		assertEquals("?", frames.get(0).getFunction());
		assertEquals("save", frames.get(1).getFunction());
		assertEquals("/earth/form/assets/form-1.js", frames.get(1).getFilename());
		// an extension's script is not Collect Earth's
		assertFalse(PageErrorReporter.framesOf("x@chrome-extension://abc/content.js:1:1").get(0).isInApp());
		assertTrue(PageErrorReporter.framesOf("no frames here").isEmpty());
		assertTrue(PageErrorReporter.framesOf(null).isEmpty());
	}

	@Test
	public void theSameErrorIsSentOnceAndASessionSendsThirtyAtMost() {
		assertTrue(reporter.report(error("form", "error", "Error", "boom", CHROME)));
		assertFalse(reporter.report(error("form", "error", "Error", "boom", CHROME)));
		// the same message from another page is another error
		assertTrue(reporter.report(error("map", "error", "Error", "boom", CHROME)));
		for (int i = 0; i < 40; i++) {
			reporter.report(error("map", "rejection", "Error", "boom " + i, ""));
		}
		assertEquals(PageErrorReporter.MOST_PER_SESSION, sent.size());
	}

	@Test
	public void whatAPageSendsIsCutAndNamedSafely() {
		StringBuilder long_ = new StringBuilder();
		for (int i = 0; i < 3000; i++) {
			long_.append("x");
		}
		PageError e = error("../../etc", "anything", null, long_.toString(), null);
		assertTrue(reporter.report(e));
		SentryEvent event = sent.get(0);
		assertEquals("other", event.getTag("page"));
		assertEquals("other", event.getTag("page.error"));
		SentryException exception = event.getExceptions().get(0);
		assertEquals("Error", exception.getType());
		assertEquals(PageErrorReporter.MESSAGE_LENGTH + 1, exception.getValue().length());
		assertNull(exception.getStacktrace());
		assertNull(event.getExtra("path"));
		assertFalse(reporter.report(null));
	}
}
