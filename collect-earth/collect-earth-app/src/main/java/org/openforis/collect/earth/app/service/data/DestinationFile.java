package org.openforis.collect.earth.app.service.data;

import java.io.File;
import java.util.Locale;

import org.apache.commons.io.FilenameUtils;

/**
 * Where a page asks the server to write a file (an export, the IPCC zip, the missing plots): always with the
 * extension of what is written. A page can name any path, and the server runs as the user, so a page of a project's
 * own form ("balloon", from a project file someone sent) could otherwise have an export written as a .bat in the
 * folder Windows runs at login.
 */
public final class DestinationFile {

	private DestinationFile() {
	}

	/** The path, with ".extension" added when it does not end with it already (whatever the case) */
	public static File of(String path, String extension) {
		File file = new File(path.trim());
		if (FilenameUtils.getExtension(file.getName()).toLowerCase(Locale.ROOT).equals(extension.toLowerCase(Locale.ROOT))) {
			return file;
		}
		return new File(file.getPath() + "." + extension);
	}
}
