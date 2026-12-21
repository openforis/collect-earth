package org.openforis.collect.earth.app.server.api;

import java.util.Collections;
import java.util.Map;

import org.openforis.collect.earth.app.service.PracticePlotService;
import org.openforis.collect.earth.app.service.cloud.CloudApiClient;
import org.openforis.collect.earth.app.view.Messages;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * "Jump to plot" (PracticePlotService): a plot of the project opened to show and practise on, the answers given to it
 * to start from, and a form that stores and sends nothing.
 */
@RestController
public class PracticeController {

	private final Logger logger = LoggerFactory.getLogger(PracticeController.class);
	private final PracticePlotService practice;

	@Autowired
	public PracticeController(PracticePlotService practice) {
		this.practice = practice;
	}

	/** The plot opened to practise on (see PracticePlotService.open); 404 practice.notFound for a plot of no plot file */
	@GetMapping("/api/practice/open")
	public Map<String, Object> open(@RequestParam("id") String plot) {
		try {
			return practice.open(plot);
		} catch (PracticePlotService.NotFoundException e) {
			throw new ApiException(HttpStatus.NOT_FOUND, "practice.notFound", Messages.getString("PracticePlot.notFound")); //$NON-NLS-1$ //$NON-NLS-2$
		} catch (CloudApiClient.CloudApiException e) {
			logger.warn("The plot to practise on could not be read from the cloud: {}", e.getMessage()); //$NON-NLS-1$
			throw new ApiException(HttpStatus.BAD_GATEWAY, "practice.cloud", Messages.getString("PracticePlot.cloudFailed")); //$NON-NLS-1$ //$NON-NLS-2$
		} catch (java.io.IOException e) {
			logger.warn("The plot to practise on could not be read: {}", e.getMessage()); //$NON-NLS-1$
			throw new ApiException(HttpStatus.BAD_GATEWAY, "practice.cloud", Messages.getString("PracticePlot.cloudFailed")); //$NON-NLS-1$ //$NON-NLS-2$
		} catch (Exception e) {
			logger.error("The plot to practise on could not be opened", e); //$NON-NLS-1$
			throw new ApiException(HttpStatus.INTERNAL_SERVER_ERROR, "practice.failed", Messages.getString("PracticePlot.failed")); //$NON-NLS-1$ //$NON-NLS-2$
		}
	}

	/** The form starts again from an answer given to the plot ({@code answer}, from 0), or empty (-1) */
	@PostMapping("/api/practice/start")
	public Map<String, Object> start(@RequestParam("answer") int answer) {
		if (!practice.startFrom(answer)) {
			throw new ApiException(HttpStatus.CONFLICT, "practice.noAnswer", Messages.getString("PracticePlot.notOpen")); //$NON-NLS-1$ //$NON-NLS-2$
		}
		return Collections.singletonMap("startedFrom", answer); //$NON-NLS-1$
	}
}
