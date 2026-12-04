package org.openforis.collect.earth.app.server.api;

import org.openforis.collect.earth.app.service.PageErrorReporter;
import org.openforis.collect.earth.app.service.PageErrorReporter.PageError;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * The errors of Collect Earth's own pages (errorReports.ts), for Sentry (PageErrorReporter). Behind ApiHeaderFilter as
 * the rest of the API: only Collect Earth's pages can send them.
 */
@RestController
public class PageErrorsController {

	private final PageErrorReporter reporter;

	@Autowired
	public PageErrorsController(PageErrorReporter reporter) {
		this.reporter = reporter;
	}

	@PostMapping("/api/page-errors")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	public void report(@RequestBody PageError error) {
		reporter.report(error);
	}
}
