package org.openforis.collect.earth.app.server.api;

import java.util.Map;

import org.openforis.collect.earth.app.service.LocalPropertiesService;
import org.openforis.collect.earth.app.service.tools.ProjectPlotFiles;
import org.openforis.collect.earth.app.view.Messages;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/**
 * Project > Switch plot file (ProjectPlotFiles): the plot files of the project file, and the switch to one. Not in a cloud
 * project, whose plot files its coordinator gives out (the menu has the entry disabled there).
 */
@RestController
public class PlotFilesController {

	/** The body of the switch: the file chosen */
	public static class ChooseRequest {
		public String path;
	}

	private final ProjectPlotFiles plotFiles;
	private final LocalPropertiesService properties;

	@Autowired
	public PlotFilesController(ProjectPlotFiles plotFiles, LocalPropertiesService properties) {
		this.plotFiles = plotFiles;
		this.properties = properties;
	}

	@GetMapping("/api/project/plotFiles")
	public Map<String, Object> list() {
		return plotFiles.list();
	}

	@PostMapping("/api/project/plotFile")
	public Map<String, Object> choose(@RequestBody ChooseRequest request) {
		if (properties.isCloudSyncEnabled()) {
			throw new ApiException(HttpStatus.CONFLICT, "plotFiles.cloudProject", Messages.getString("PlotFiles.cloudProject")); //$NON-NLS-1$ //$NON-NLS-2$
		}
		try {
			return plotFiles.choose(request == null ? null : request.path);
		} catch (ProjectPlotFiles.RefusedException e) {
			throw new ApiException(HttpStatus.CONFLICT, "plotFiles.refused", e.getMessage()); //$NON-NLS-1$
		}
	}
}
