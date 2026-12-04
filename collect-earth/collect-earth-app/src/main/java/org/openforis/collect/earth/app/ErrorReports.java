package org.openforis.collect.earth.app;

/**
 * Where Collect Earth's error reports go: its Sentry project. The desktop (EarthApp, and the log's appender in
 * log4j2.xml), the errors of its pages (PageErrorReporter) and the local dashboard's pages (LocalDashboardService)
 * all report there. The cloud server sends its own to the same project by default (collect-earth-cloud's
 * src/telemetry.ts).
 */
public final class ErrorReports {

	/** The DSN the desktop has always used: with the legacy secret key, which today's Sentry ignores. */
	public static final String SENTRY_DSN = "https://24dd6a90c1e4461484712db99c3b3bb7:831e42661c5c4ff3aa5eca270db3f619@sentry.io/299626"; //$NON-NLS-1$

	/** Its public form, for what is given to a web page. */
	public static final String PUBLIC_SENTRY_DSN = "https://24dd6a90c1e4461484712db99c3b3bb7@sentry.io/299626"; //$NON-NLS-1$

	private ErrorReports() {
	}
}
