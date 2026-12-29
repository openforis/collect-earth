package org.openforis.collect.earth.app.logging;

import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;

/**
 * A disk with no space left, as the errors logged say it: the database cannot write (SQLite's SQLITE_FULL, "database or
 * disk is full"), nor a file ("No space left on device", Windows' "not enough space on the disk"). Not a fault of Collect
 * Earth: the person is told (NoticeAppender), and Sentry gets only the first of a session (EarthApp's filter), where one
 * person with a full disk sent 94 reports in an evening, one per save.
 */
public final class DiskFull {

	/** How long after telling the person it is told again */
	static final long TOLD_AGAIN_AFTER_MS = 10 * 60 * 1000L;

	private static final AtomicBoolean reported = new AtomicBoolean();
	private static final AtomicLong toldAt = new AtomicLong();

	private DiskFull() {
	}

	/** Whether the error, or one of its causes, says that the disk is full */
	public static boolean in(Throwable error) {
		int depth = 0;
		for (Throwable t = error; t != null && depth < 20; t = t.getCause(), depth++) {
			if (says(t.getMessage())) {
				return true;
			}
		}
		return false;
	}

	/** Whether a message says that the disk is full */
	public static boolean says(String message) {
		if (message == null) {
			return false;
		}
		String m = message.toLowerCase(java.util.Locale.ROOT);
		return m.contains("sqlite_full") || m.contains("database or disk is full") || m.contains("no space left on device")
				|| m.contains("not enough space on the disk");
	}

	/** Whether this report of a full disk is the first since the start: the only one sent to Sentry */
	public static boolean firstReport() {
		return reported.compareAndSet(false, true);
	}

	/** Whether the person is to be told now: the first time, then at most every TOLD_AGAIN_AFTER_MS */
	static boolean tellNow(long now) {
		long last = toldAt.get();
		return (last == 0 || now - last >= TOLD_AGAIN_AFTER_MS) && toldAt.compareAndSet(last, now);
	}

	/** For the tests */
	static void reset() {
		reported.set(false);
		toldAt.set(0);
	}
}
