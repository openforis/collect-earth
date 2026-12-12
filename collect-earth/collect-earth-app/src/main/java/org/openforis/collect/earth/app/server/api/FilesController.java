package org.openforis.collect.earth.app.server.api;

import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

import javax.servlet.http.HttpServletRequest;

import org.apache.commons.io.FilenameUtils;
import org.apache.commons.lang3.StringUtils;
import org.openforis.collect.earth.app.CollectEarthUtils;
import org.openforis.collect.earth.app.service.data.DestinationFile;
import org.openforis.collect.earth.app.service.NativeFileChooser;
import org.openforis.collect.earth.app.service.NativeFileChooser.BusyException;
import org.openforis.collect.earth.app.service.NativeFileChooser.Mode;
import org.openforis.collect.earth.app.service.NativeFileChooser.NoDisplayException;
import org.openforis.collect.earth.app.view.Messages;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * A path for a page: a browser can only hand a page the contents of a file, and Collect Earth needs where it is (a
 * project, a CSV of plots, a folder to export to). The server runs on the user's computer, so it shows the dialog.
 * <p>
 * Answers {@code {path}} ({@code {paths}} when several files were asked for) or {@code {cancelled: true}}. Without a
 * display there is nothing the page can do but say so: 503 files.noDisplay. While another dialog is open: 409
 * files.busy, as the user has a dialog to answer first.
 * <p>
 * It also opens a file the server wrote (an export) with the program of the system, or the folder it is in, for the
 * buttons of the job panel.
 */
@RestController
public class FilesController {

	/** Opens a file or a folder outside the browser */
	public interface Opener {
		void open(File file) throws IOException;
	}

	/** The extensions of the files the exports write (ExportRequest.Format, the IPCC and analysis zips) */
	private static final Set<String> EXPORTED = Set.of("csv", "kml", "zip"); //$NON-NLS-1$ //$NON-NLS-2$ //$NON-NLS-3$

	private final NativeFileChooser chooser;
	private final Opener openFile;
	private final Opener openFolder;

	@Autowired
	public FilesController(NativeFileChooser chooser) {
		this(chooser, file -> {
			if (!CollectEarthUtils.openFile(file)) {
				throw new IOException("No program opens " + file);
			}
		}, folder -> CollectEarthUtils.openFolderInExplorer(folder.getAbsolutePath()));
	}

	/** For the tests: how a file and a folder are opened. */
	FilesController(NativeFileChooser chooser, Opener openFile, Opener openFolder) {
		this.chooser = chooser;
		this.openFile = openFile;
		this.openFolder = openFolder;
	}

	/** The fields a page leaves out take these values; an unknown mode is a bad request. */
	public static class Request {
		public Mode mode = Mode.OPEN;
		public List<String> extensions = Collections.emptyList();
		public String suggested;
		/** Several files to open; only with the OPEN mode */
		public boolean multiple;
	}

	public static class PathRequest {
		public String path;
	}

	public static class CopyRequest {
		public String from;
		/** The name the save dialog suggests */
		public String suggested;
	}

	@PostMapping("/api/files/choose")
	public Map<String, Object> choose(@RequestBody Request request) {
		// "mode": null and "extensions": null set the fields to null, over their defaults
		Mode mode = request.mode != null ? request.mode : Mode.OPEN;
		List<String> extensions = request.extensions != null ? request.extensions : Collections.emptyList();
		try {
			if (request.multiple && mode == Mode.OPEN) {
				List<String> paths = chooser.chooseMany(extensions, request.suggested);
				return paths == null || paths.isEmpty() ? Collections.singletonMap("cancelled", true) : Collections.singletonMap("paths", paths);
			}
			String path = chooser.choose(mode, extensions, request.suggested);
			return path == null ? Collections.singletonMap("cancelled", true) : Collections.singletonMap("path", path);
		} catch (NoDisplayException e) {
			throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "files.noDisplay", Messages.getString("FilesController.noDisplay"));
		} catch (BusyException e) {
			throw new ApiException(HttpStatus.CONFLICT, "files.busy", Messages.getString("FilesController.busy"));
		}
	}

	/** Opens the file with the program of the system for its kind, as the Swing export did with a CSV or a KML. */
	@PostMapping("/api/files/open")
	public Map<String, Object> open(@RequestBody PathRequest request) throws IOException {
		File file = existing(request);
		// Only what the exports write: any other file (a .bat dropped on a page by a project's balloon, say) would run
		if (!file.isFile() || !EXPORTED.contains(FilenameUtils.getExtension(file.getName()).toLowerCase(Locale.ROOT))) {
			throw new ApiException(HttpStatus.FORBIDDEN, "files.notExport", Messages.getString("FilesController.notExport"));
		}
		openFile.open(file);
		return done(file);
	}

	/**
	 * Opens the folder of the file (or the folder itself) in the file explorer of the system. Any path: only a folder is
	 * opened, nothing runs, and the folder-type results (Divide CSV's) are anywhere the user chose.
	 */
	@PostMapping("/api/files/reveal")
	public Map<String, Object> reveal(@RequestBody PathRequest request) throws IOException {
		File file = existing(request);
		File folder = file.isDirectory() ? file : file.getParentFile();
		openFolder.open(folder != null ? folder : file);
		return done(file);
	}

	/**
	 * Saves a file the server wrote in the temporary folder (the missing plots) where the user chooses in the save
	 * dialog, which the server shows itself, as the Save as button of the Swing dialog did. Only from the temporary
	 * folder, only a file of the kinds the exports write, and only where the user said, with the same extension: a page
	 * (a project's own form among them) is handed no way to write a file of its choosing where it likes, such as a .bat
	 * it uploaded into the folder Windows runs at login. Answers {@code {path}}, or {@code {cancelled: true}}.
	 */
	@PostMapping("/api/files/copy")
	public Map<String, Object> copy(@RequestBody CopyRequest request) throws IOException {
		File from = new File(StringUtils.trimToEmpty(request == null ? null : request.from));
		if (request == null || StringUtils.isBlank(request.from) || !from.isFile()) {
			throw new ApiException(HttpStatus.NOT_FOUND, "files.missing", Messages.getString("FilesController.missing"));
		}
		File temp = new File(System.getProperty("java.io.tmpdir")).getCanonicalFile();
		if (!from.getCanonicalFile().toPath().startsWith(temp.toPath())) {
			throw new ApiException(HttpStatus.FORBIDDEN, "files.notTemporary", Messages.getString("FilesController.notTemporary"));
		}
		String extension = FilenameUtils.getExtension(from.getName()).toLowerCase(Locale.ROOT);
		if (!EXPORTED.contains(extension)) {
			throw new ApiException(HttpStatus.FORBIDDEN, "files.notExport", Messages.getString("FilesController.notExport"));
		}
		String chosen;
		try {
			chosen = chooser.choose(Mode.SAVE, Collections.singletonList(extension), StringUtils.trimToNull(FilenameUtils.getName(StringUtils.trimToEmpty(request.suggested))));
		} catch (NoDisplayException e) {
			throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "files.noDisplay", Messages.getString("FilesController.noDisplay"));
		} catch (BusyException e) {
			throw new ApiException(HttpStatus.CONFLICT, "files.busy", Messages.getString("FilesController.busy"));
		}
		if (StringUtils.isBlank(chosen)) {
			return Collections.singletonMap("cancelled", true);
		}
		File to = DestinationFile.of(chosen, extension);
		org.apache.commons.io.FileUtils.copyFile(from, to);
		return done(to);
	}

	/**
	 * A file dropped on the page: the browser gives the page its bytes and its name, not its path, so the page sends
	 * them here, and gets the path of the copy in the temporary folder to import or load as if it had been chosen.
	 */
	@PostMapping("/api/files/upload")
	public Map<String, Object> upload(@RequestParam("name") String name, HttpServletRequest request) throws IOException {
		// The name only, wherever it came from (a Windows path on a Linux server too): no folder of the user's choosing
		String base = StringUtils.trimToEmpty(name).replaceAll("^.*[\\\\/]", "");
		if (StringUtils.isBlank(base)) {
			throw new ApiException("files.noName", Messages.getString("FilesController.missing"));
		}
		File folder = Files.createTempDirectory("collect-earth-dropped").toFile();
		File file = new File(folder, base);
		try (InputStream in = request.getInputStream()) {
			Files.copy(in, file.toPath(), StandardCopyOption.REPLACE_EXISTING);
		}
		return done(file);
	}

	private static File existing(PathRequest request) {
		File file = new File(StringUtils.trimToEmpty(request == null ? null : request.path));
		if (request == null || StringUtils.isBlank(request.path) || !file.exists()) {
			throw new ApiException(HttpStatus.NOT_FOUND, "files.missing", Messages.getString("FilesController.missing"));
		}
		return file;
	}

	private static Map<String, Object> done(File file) {
		Map<String, Object> answer = new LinkedHashMap<>();
		answer.put("path", file.getAbsolutePath());
		return answer;
	}
}
