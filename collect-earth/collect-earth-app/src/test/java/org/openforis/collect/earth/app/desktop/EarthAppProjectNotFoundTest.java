package org.openforis.collect.earth.app.desktop;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.text.MessageFormat;
import java.util.Locale;
import java.util.ResourceBundle;

import org.junit.jupiter.api.Test;

/**
 * A project file double-clicked that is not there: Java gives the path on Windows through the system's code page, so a
 * letter it lacks arrives as "?". When it cannot be found again (LostCharacters), the person is told, where Collect Earth
 * used to start with the project before, or do nothing at all when it was running already.
 */
public class EarthAppProjectNotFoundTest {

	private static final String PATH = "C:\\Users\\??\\Proyecto.cep";

	@Test
	public void theMessageNamesTheFileAndTheMenuToOpenItWith() {
		String message = EarthApp.projectNotFound(PATH);
		assertTrue(message.contains(PATH), message);
		assertTrue(message.contains("\u203a"), message);
		assertFalse(message.contains("{"), message);
	}

	@Test
	public void everyLanguageFormatsIt() {
		for (String language : new String[] { "en", "es", "fr", "pt", "tr" }) {
			ResourceBundle bundle = ResourceBundle.getBundle("org.openforis.collect.earth.app.view.Messages", Locale.forLanguageTag(language));
			String message = MessageFormat.format(bundle.getString("EarthApp.projectNotFound"), PATH, "File \u203a Import CEP file");
			assertTrue(message.contains(PATH) && message.contains("Import CEP file"), language + ": " + message);
			// an apostrophe MessageFormat swallows ("d'un", "Windows'un") would join the words around it
			assertFalse(message.contains("{") || message.contains("dun ") || message.contains("Windowsun"), language + ": " + message);
		}
	}
}
