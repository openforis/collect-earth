package org.openforis.collect.earth.app.service.tools;

import java.io.BufferedReader;
import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.function.Function;

import org.apache.commons.lang3.StringUtils;
import org.openforis.collect.earth.app.desktop.EarthApp;
import org.openforis.collect.earth.app.service.LocalPropertiesService;
import org.openforis.collect.earth.app.service.LocalPropertiesService.EarthProperty;
import org.openforis.collect.earth.app.service.settings.SampleFileCheck;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

/**
 * The plot files the project file brought (the CSV files of its folder, which a project file often has several of: a grid
 * at several spacings, a training set...), and the switch from one to another in a few clicks, from the Project menu,
 * rather than through the settings. The plots are made again from the file chosen, as when the settings change it.
 */
@Component
public class ProjectPlotFiles {

	/** A file asked for that is not one of the project's, or one that cannot be a plot file */
	public static class RefusedException extends Exception {
		private static final long serialVersionUID = 1L;

		public RefusedException(String message) {
			super(message);
		}
	}

	/** The folders a project file brings that hold no plot files: the balloon's files, the web form's */
	private static final List<String> NOT_PLOTS = Arrays.asList("earthfiles", "webfiles"); //$NON-NLS-1$ //$NON-NLS-2$

	private final Logger logger = LoggerFactory.getLogger(ProjectPlotFiles.class);
	private final LocalPropertiesService properties;
	private final Function<String, Map<String, Object>> sampleFileCheck;
	private final Runnable reload;

	@Autowired
	public ProjectPlotFiles(LocalPropertiesService properties, SampleFileCheck sampleFileCheck) {
		this(properties, sampleFileCheck::check, EarthApp::reloadPlots);
	}

	/** For the tests: the check of a plot file and what reloads the plots */
	public ProjectPlotFiles(LocalPropertiesService properties, Function<String, Map<String, Object>> sampleFileCheck, Runnable reload) {
		this.properties = properties;
		this.sampleFileCheck = sampleFileCheck;
		this.reload = reload;
	}

	/**
	 * The CSV (and CED) files of the project's folder and of its folders, one level down: {@code files} ({@code name},
	 * its path from the project's folder; {@code path}; {@code rows}, its lines but the first; {@code current}), and
	 * {@code current}, the plot file now, which may be elsewhere. Empty without a project.
	 */
	public Map<String, Object> list() {
		File current = currentFile();
		List<Map<String, Object>> files = new ArrayList<>();
		for (File file : candidates()) {
			Map<String, Object> item = new LinkedHashMap<>();
			item.put("name", nameOf(file)); //$NON-NLS-1$
			item.put("path", file.getAbsolutePath()); //$NON-NLS-1$
			item.put("rows", rowsOf(file)); //$NON-NLS-1$
			item.put("current", current != null && same(file, current)); //$NON-NLS-1$
			files.add(item);
		}
		Map<String, Object> answer = new LinkedHashMap<>();
		answer.put("current", current == null ? "" : current.getAbsolutePath()); //$NON-NLS-1$ //$NON-NLS-2$
		answer.put("files", files); //$NON-NLS-1$
		return answer;
	}

	/**
	 * Makes one of the project's files the plot file, and the plots are made again from it. Refused for a file that is
	 * not one of {@link #list()}'s, and for one the settings would refuse (SampleFileCheck: no plots, columns the survey
	 * does not have, places that are no degrees), with what is wrong. Answers {@code {path, changed}}.
	 */
	public Map<String, Object> choose(String path) throws RefusedException {
		File chosen = null;
		for (File file : candidates()) {
			if (StringUtils.isNotBlank(path) && same(file, new File(path.trim()))) {
				chosen = file;
			}
		}
		if (chosen == null) {
			throw new RefusedException(org.openforis.collect.earth.app.view.Messages.getString("PlotFiles.notOfProject")); //$NON-NLS-1$
		}
		Map<String, Object> answer = new LinkedHashMap<>();
		answer.put("path", chosen.getAbsolutePath()); //$NON-NLS-1$
		File current = currentFile();
		if (current != null && same(chosen, current)) {
			answer.put("changed", false); //$NON-NLS-1$
			return answer;
		}
		Map<String, Object> check = sampleFileCheck.apply(chosen.getAbsolutePath());
		if (check != null && SampleFileCheck.isBlocking(check)) {
			throw new RefusedException(blockingMessage(check));
		}
		properties.setValue(EarthProperty.SAMPLE_FILE, chosen.getAbsolutePath());
		logger.info("The plot file is now {}", chosen.getName()); //$NON-NLS-1$
		reload.run();
		answer.put("changed", true); //$NON-NLS-1$
		return answer;
	}

	@SuppressWarnings("unchecked")
	private static String blockingMessage(Map<String, Object> check) {
		for (Map<String, Object> problem : (List<Map<String, Object>>) check.get("problems")) { //$NON-NLS-1$
			if (Boolean.TRUE.equals(problem.get("blocking"))) { //$NON-NLS-1$
				return String.valueOf(problem.get("message")); //$NON-NLS-1$
			}
		}
		return ""; //$NON-NLS-1$
	}

	private File projectFolder() {
		String folder = properties.getProjectFolder();
		File dir = StringUtils.isBlank(folder) ? null : new File(folder);
		return dir != null && dir.isDirectory() ? dir : null;
	}

	private File currentFile() {
		String csv = properties.getCsvFile();
		return StringUtils.isBlank(csv) ? null : new File(csv);
	}

	/** The plot files a project file can bring: CSV and CED files of its folder and of its folders, one level down */
	List<File> candidates() {
		File folder = projectFolder();
		List<File> files = new ArrayList<>();
		if (folder == null) {
			return files;
		}
		addPlotFiles(folder, files);
		File[] children = folder.listFiles(File::isDirectory);
		if (children != null) {
			for (File child : children) {
				if (!child.getName().startsWith(".") && !NOT_PLOTS.contains(child.getName().toLowerCase(Locale.ROOT))) { //$NON-NLS-1$
					addPlotFiles(child, files);
				}
			}
		}
		File root = folder;
		files.sort(Comparator.comparing((File f) -> !f.getParentFile().equals(root)).thenComparing(f -> f.getName().toLowerCase(Locale.ROOT)));
		return files;
	}

	private static void addPlotFiles(File folder, List<File> into) {
		File[] found = folder.listFiles((dir, name) -> {
			String lower = name.toLowerCase(Locale.ROOT);
			return !name.startsWith(".") && (lower.endsWith(".csv") || lower.endsWith(".ced")); //$NON-NLS-1$ //$NON-NLS-2$
		});
		if (found != null) {
			for (File file : found) {
				if (file.isFile()) {
					into.add(file);
				}
			}
		}
	}

	private String nameOf(File file) {
		File folder = projectFolder();
		if (folder != null && file.getParentFile() != null && !file.getParentFile().equals(folder)) {
			return file.getParentFile().getName() + "/" + file.getName(); //$NON-NLS-1$
		}
		return file.getName();
	}

	/** Its lines but the first (a header, most often), the empty ones left out: about its plots, without reading them */
	private static long rowsOf(File file) {
		try (BufferedReader reader = Files.newBufferedReader(file.toPath(), StandardCharsets.ISO_8859_1)) {
			return Math.max(0, reader.lines().filter(StringUtils::isNotBlank).count() - 1);
		} catch (IOException | java.io.UncheckedIOException e) {
			return 0;
		}
	}

	private static boolean same(File a, File b) {
		try {
			return a.getCanonicalFile().equals(b.getCanonicalFile());
		} catch (IOException e) {
			return a.getAbsoluteFile().equals(b.getAbsoluteFile());
		}
	}
}
