package org.openforis.collect.earth.app.service;

import java.io.File;

import org.apache.commons.lang3.StringUtils;

/**
 * File paths with characters lost as "?" on the way to Collect Earth, found again. Windows refuses "?" in a name, so a
 * "?" in a path that does not exist is a character a conversion through the system's code page lost:
 * <ul>
 * <li>earth.properties, which Collect Earth 1 wrote as Windows-1252 text: the plot file "...He\u0301ctor_B2.csv" (the
 * accent a mark of its own, as files from a Mac often are) was saved as "...He?ctor_B2.csv" (Sentry, 1.23.19);</li>
 * <li>the project file double-clicked: Java gives a program its arguments on Windows through that code page, so a project
 * file in "C:\Users\张伟\..." (Chinese on a Western Windows) arrives as "C:\Users\??\...".</li>
 * </ul>
 * The character is lost, but the file is there: found folder by folder when one name of each, and one only, has a
 * character where the path has a "?".
 */
public final class LostCharacters {

	private LostCharacters() {
	}

	/** One character lost as "?": a pair of surrogates (an emoji) was one "?" too */
	private static final String LOST_CHARACTER = "(?:[\\uD800-\\uDBFF][\\uDC00-\\uDFFF]|.)";

	/**
	 * A path with characters lost as "?" (see the class), found again folder by folder: the path of
	 * the one file or folder at each level whose name matches, each "?" standing for one character. The path as it is
	 * when it exists, has no "?", or a level has no such name or more than one.
	 */
	public static String repaired(String path) {
		if (StringUtils.isBlank(path) || path.indexOf('?') < 0 || new File(path).exists()) {
			return path;
		}
		String[] parts = path.split("[\\\\/]", -1);
		File current = parts[0].isEmpty() ? new File(File.separator) : new File(parts[0] + File.separator);
		for (int i = 1; i < parts.length; i++) {
			String part = parts[i];
			if (part.isEmpty()) {
				continue;
			}
			File next = new File(current, part);
			if (part.indexOf('?') >= 0 && !next.exists()) {
				StringBuilder regex = new StringBuilder();
				String[] pieces = part.split("\\?", -1);
				for (int p = 0; p < pieces.length; p++) {
					if (p > 0) {
						regex.append(LOST_CHARACTER);
					}
					regex.append(java.util.regex.Pattern.quote(pieces[p]));
				}
				java.util.regex.Pattern pattern = java.util.regex.Pattern.compile(regex.toString(), java.util.regex.Pattern.DOTALL);
				String[] names = current.list();
				if (names == null) {
					return path;
				}
				String found = null;
				for (String name : names) {
					if (pattern.matcher(name).matches()) {
						if (found != null) {
							return path; // more than one: not this one or that one by a guess
						}
						found = name;
					}
				}
				if (found == null) {
					return path;
				}
				next = new File(current, found);
			}
			current = next;
		}
		return current.exists() ? current.getPath() : path;
	}
}
