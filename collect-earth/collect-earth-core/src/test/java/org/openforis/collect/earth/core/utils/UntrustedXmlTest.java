package org.openforis.collect.earth.core.utils;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** A record from someone else that declares a DOCTYPE is found before Collect reads it, and nothing it names is fetched */
public class UntrustedXmlTest {

	private static final String RECORD = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<plot><id>7</id></plot>";

	@TempDir
	File folder;

	@Test
	public void aRecordAsCollectWritesItDeclaresNone() {
		assertFalse(UntrustedXml.declaresDoctype(RECORD));
		assertFalse(UntrustedXml.declaresDoctype("<plot><comment>&lt;!DOCTYPE in a text</comment></plot>"));
		// Not XML: Collect says so itself
		assertFalse(UntrustedXml.declaresDoctype("not xml"));
		assertFalse(UntrustedXml.declaresDoctype((String) null));
	}

	@Test
	public void aDoctypeIsFoundWithoutFetchingWhatItNames() throws Exception {
		try (ServerSocket server = new ServerSocket(0, 1, InetAddress.getLoopbackAddress())) {
			server.setSoTimeout(300);
			String url = "http://127.0.0.1:" + server.getLocalPort() + "/x.dtd";
			assertTrue(UntrustedXml.declaresDoctype("<?xml version=\"1.0\"?><!DOCTYPE plot [<!ENTITY % d SYSTEM \"" + url + "\"> %d;]><plot>&x;</plot>"));
			assertTrue(UntrustedXml.declaresDoctype("<!DOCTYPE plot SYSTEM \"" + url + "\"><plot/>"));
			assertTrue(UntrustedXml.declaresDoctype("<!DOCTYPE plot [<!ENTITY x SYSTEM \"file:///etc/hostname\">]><plot><id>&x;</id></plot>"));
			boolean fetched;
			try {
				server.accept().close();
				fetched = true;
			} catch (SocketTimeoutException e) {
				fetched = false;
			}
			assertFalse(fetched, "the DTD was fetched");
		}
	}

	@Test
	public void aDoctypeInUtf16IsFoundToo() {
		byte[] utf16 = "<?xml version=\"1.0\" encoding=\"UTF-16\"?><!DOCTYPE plot [<!ENTITY x \"y\">]><plot>&x;</plot>".getBytes(StandardCharsets.UTF_16);
		assertTrue(UntrustedXml.declaresDoctype(new ByteArrayInputStream(utf16)));
		assertFalse(UntrustedXml.declaresDoctype(new ByteArrayInputStream(RECORD.replace("UTF-8", "UTF-16").getBytes(StandardCharsets.UTF_16))));
	}

	@Test
	public void theEntryOfADataExportThatDeclaresOneIsNamed() throws Exception {
		File zip = new File(folder, "export.zip");
		try (ZipOutputStream out = new ZipOutputStream(new FileOutputStream(zip))) {
			out.putNextEntry(new ZipEntry("idml.xml"));
			out.write("<survey/>".getBytes(StandardCharsets.UTF_8));
			out.putNextEntry(new ZipEntry("data/1/1.xml"));
			out.write(RECORD.getBytes(StandardCharsets.UTF_8));
			out.putNextEntry(new ZipEntry("data/1/notes.txt"));
			out.write("<!DOCTYPE text>".getBytes(StandardCharsets.UTF_8));
		}
		assertNull(UntrustedXml.entryDeclaringDoctype(zip));
		File bad = new File(folder, "bad.zip");
		try (ZipOutputStream out = new ZipOutputStream(new FileOutputStream(bad))) {
			out.putNextEntry(new ZipEntry("data/1/1.xml"));
			out.write(RECORD.getBytes(StandardCharsets.UTF_8));
			out.putNextEntry(new ZipEntry("data/1/2.XML"));
			out.write("<!DOCTYPE plot [<!ENTITY x SYSTEM \"file:///etc/hostname\">]><plot>&x;</plot>".getBytes(StandardCharsets.UTF_8));
		}
		assertEquals("data/1/2.XML", UntrustedXml.entryDeclaringDoctype(bad));
	}
}
