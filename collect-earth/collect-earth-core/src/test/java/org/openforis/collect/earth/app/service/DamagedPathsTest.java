package org.openforis.collect.earth.app.service;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.nio.charset.Charset;
import java.nio.file.Files;
import java.util.Properties;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.openforis.collect.earth.app.service.LocalPropertiesService.EarthProperty;

/**
 * File names with characters Windows-1252 lacks. Collect Earth 1 wrote earth.properties in that encoding, so the plot
 * file of "Malla_Densificada_Cuenca_Balsas_2026_He\u0301ctor_B2.csv" (the accent a mark of its own, as from a Mac) was
 * saved as "...He?ctor_B2.csv", a name Windows refuses (Sentry, 1.23.19).
 */
class DamagedPathsTest {

	@TempDir
	File folder;

	/** "Héctor" written as an "e" and an accent of its own (NFD) */
	private static final String HECTOR = "He\u0301ctor";

	private File file(String... names) throws Exception {
		File f = folder;
		for (int i = 0; i < names.length - 1; i++) {
			f = new File(f, names[i]);
		}
		f.mkdirs();
		File file = new File(f, names[names.length - 1]);
		Files.write(file.toPath(), "id,x,y\n".getBytes(Charset.forName("UTF-8")));
		return file;
	}

	/** The path as Collect Earth 1 saved it: through Windows-1252, the characters it lacks as "?" */
	private static String damaged(String path) {
		return new String(path.getBytes(Charset.forName("windows-1252")), Charset.forName("windows-1252"));
	}

	@Test
	void collectEarth2WritesAndReadsTheNameWhole() throws Exception {
		Properties written = new Properties();
		written.setProperty("csv", "C:\\CONAFOR\\Malla_" + HECTOR + "_B2.csv");
		ByteArrayOutputStream out = new ByteArrayOutputStream();
		written.store(out, null); // as storeProperties: escaped to ASCII
		File saved = new File(folder, "earth.properties");
		Files.write(saved.toPath(), out.toByteArray());
		Properties read = new Properties();
		LocalPropertiesService.load(read, saved);
		assertEquals(written.getProperty("csv"), read.getProperty("csv"));
	}

	@Test
	void aFileOrFolderNameWithACharacterLostIsFoundAgain() throws Exception {
		File plots = file("CONAFOR", "Parcelas_" + HECTOR, "Malla_" + HECTOR + "_B2.csv");
		String damaged = damaged(plots.getPath());
		assertEquals(true, damaged.contains("He?ctor"));
		assertEquals(plots.getPath(), LocalPropertiesService.repairedPath(damaged));
		// A character of no Western encoding at all (Polish), and one outside the plane of the others (an emoji)
		File polish = file("Działki", "plots.csv");
		assertEquals(polish.getPath(), LocalPropertiesService.repairedPath(damaged(polish.getPath())));
		File emoji = file("plots \uD83C\uDF33.csv");
		assertEquals(emoji.getPath(), LocalPropertiesService.repairedPath(damaged(emoji.getPath())));
	}

	// A project file double-clicked in a Chinese user's folder on a Western Windows: Java gives the path through the
	// system's code page, each letter it lacks as "?"
	@Test
	void aDoubleClickedProjectFileInAFolderOfAnotherAlphabetIsFoundAgain() throws Exception {
		File project = file("\u5f20\u4f1f", "Desktop", "\u9879\u76ee Ma\u0142opolska.cep");
		String passed = damaged(project.getPath());
		assertEquals(true, passed.contains("??"));
		assertEquals(project.getPath(), LostCharacters.repaired(passed));
	}

	@Test
	void anAmbiguousOrMissingOneIsLeftAsItIs() throws Exception {
		file("ambiguous", "plots_a.csv");
		file("ambiguous", "plots_b.csv");
		String two = new File(new File(folder, "ambiguous"), "plots_?.csv").getPath();
		assertEquals(two, LocalPropertiesService.repairedPath(two));
		String none = new File(folder, "nowhere_?.csv").getPath();
		assertEquals(none, LocalPropertiesService.repairedPath(none));
		File fine = file("fine.csv");
		assertEquals(fine.getPath(), LocalPropertiesService.repairedPath(fine.getPath()));
		assertEquals("", LocalPropertiesService.repairedPath(""));
		assertEquals(null, LocalPropertiesService.repairedPath(null));
	}

	@Test
	void theSettingsOfCollectEarth1AreRepairedAtTheStart() throws Exception {
		File plots = file("CONAFOR", "Malla_" + HECTOR + "_B2.csv");
		// earth.properties as Collect Earth 1 wrote it on Windows: Windows-1252 text, the path's "\" escaped
		File settings = new File(folder, "earth.properties");
		String line = "csv=" + damaged(plots.getPath()).replace("\\", "\\\\") + "\n";
		Files.write(settings.toPath(), line.getBytes(Charset.forName("windows-1252")));
		LocalPropertiesService service = new LocalPropertiesService(new Properties()); // never writes the user's file
		service.init(settings, new File(folder, "earth.properties_initial"));
		assertEquals(plots.getPath(), service.getValue(EarthProperty.SAMPLE_FILE));
	}
}
