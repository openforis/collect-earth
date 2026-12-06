package org.openforis.collect.earth.app.service;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.io.File;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.Properties;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** earth.properties written by Collect Earth 1 on Windows (Windows-1252) and by Collect Earth 2 (UTF-8) read alike */
class LocalPropertiesEncodingTest {

	private static final String JOSE = "Jos" + (char) 0xE9;

	@TempDir
	File folder;

	private Properties read(Charset charset) throws Exception {
		File file = new File(folder, "earth.properties");
		Files.write(file.toPath(), ("operator=" + JOSE + "\n").getBytes(charset));
		Properties properties = new Properties();
		LocalPropertiesService.load(properties, file);
		return properties;
	}

	@Test
	void aWindows1252FileOfCollectEarth1IsReadRight() throws Exception {
		assertEquals(JOSE, read(Charset.forName("windows-1252")).getProperty("operator"));
	}

	@Test
	void aUtf8FileIsReadRight() throws Exception {
		assertEquals(JOSE, read(StandardCharsets.UTF_8).getProperty("operator"));
	}
}
