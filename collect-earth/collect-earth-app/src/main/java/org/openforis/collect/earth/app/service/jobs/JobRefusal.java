package org.openforis.collect.earth.app.service.jobs;

/**
 * What a job was asked cannot be done with what the person has, such as a survey without what the job needs: its message
 * is said to them, on the page that started the job. It is not an error of Collect Earth's, so it is logged as a warning
 * and not sent to Sentry, which every such survey would otherwise do on each try.
 */
public class JobRefusal extends RuntimeException {

	private static final long serialVersionUID = 1L;

	public JobRefusal(String message) {
		super(message);
	}
}
