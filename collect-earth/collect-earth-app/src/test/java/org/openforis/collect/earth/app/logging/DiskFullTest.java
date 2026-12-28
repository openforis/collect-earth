package org.openforis.collect.earth.app.logging;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.IOException;
import java.util.List;
import java.util.Map;

import org.apache.logging.log4j.Level;
import org.apache.logging.log4j.core.LogEvent;
import org.apache.logging.log4j.core.impl.Log4jLogEvent;
import org.apache.logging.log4j.core.layout.PatternLayout;
import org.apache.logging.log4j.message.SimpleMessage;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.openforis.collect.earth.app.service.notices.NoticeService;
import org.openforis.collect.earth.app.view.Messages;

/**
 * A full disk: one person sent Sentry 94 reports of SQLITE_FULL in an evening, one per save, and was told nothing unless
 * they had switched the error notices on.
 */
public class DiskFullTest {

	private final NoticeService notices = new NoticeService();
	private final NoticeAppender appender = new NoticeAppender(notices, () -> false,
			PatternLayout.newBuilder().withPattern("%-5p %c: %m%n").build(), null);

	@BeforeEach
	void fromTheStart() {
		DiskFull.reset();
	}

	private static LogEvent error(String message, Throwable thrown) {
		return Log4jLogEvent.newBuilder().setLoggerName("org.springframework.Test").setLevel(Level.ERROR).setMessage(new SimpleMessage(message))
				.setThrown(thrown).build();
	}

	@Test
	public void itIsFoundInTheCausesWhateverTheSystemSaysIt() {
		Exception sqlite = new RuntimeException("SQL [null]; batch entry 0", new IllegalStateException("[SQLITE_FULL] Insertion failed because database is full (database or disk is full)"));
		assertTrue(DiskFull.in(sqlite));
		assertTrue(DiskFull.in(new IOException("No space left on device")));
		assertTrue(DiskFull.in(new IOException("There is not enough space on the disk")));
		assertFalse(DiskFull.in(new IOException("Access denied")));
		assertFalse(DiskFull.in(null));
	}

	@Test
	public void sentryGetsTheFirstOfASessionOnly() {
		assertTrue(DiskFull.firstReport());
		assertFalse(DiskFull.firstReport());
		assertFalse(DiskFull.firstReport());
	}

	@Test
	public void thePersonIsToldPlainlyEvenWithTheErrorNoticesOffAndNotAtEverySave() {
		Exception full = new RuntimeException("Application exception overridden by rollback exception", new IOException("[SQLITE_FULL] database or disk is full"));
		appender.append(error("Application exception overridden by rollback exception", full));
		appender.append(error("Application exception overridden by rollback exception", full));
		List<Map<String, Object>> pending = notices.pending();
		assertEquals(1, pending.size());
		assertEquals("diskFull", pending.get(0).get("kind"));
		assertEquals(Messages.getString("NoticesPage.diskFull.message"), pending.get(0).get("message"));
		// Another error, with the notices off: nothing, as before
		appender.append(error("The KML could not be generated", null));
		assertEquals(1, notices.pending().size());
		// Told again after a while, not before
		long now = System.currentTimeMillis();
		assertFalse(DiskFull.tellNow(now + 1000));
		assertTrue(DiskFull.tellNow(now + DiskFull.TOLD_AGAIN_AFTER_MS + 1000));
	}
}
