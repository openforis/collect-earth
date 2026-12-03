package org.openforis.collect.earth.app.service.cloud;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.io.File;
import java.io.IOException;
import java.io.OutputStream;
import java.lang.reflect.Field;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.concurrent.atomic.AtomicReference;

import org.apache.commons.codec.digest.DigestUtils;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.openforis.collect.earth.app.service.LocalPropertiesService;
import org.openforis.collect.earth.app.service.cloud.CloudApiClient.AssignmentInfo;

import com.sun.net.httpserver.HttpServer;

/** An assigned plots file that arrives wrong (a bad checksum, a dropped connection) leaves the one in use as it was. */
class CloudApiClientDownloadTest {

	@TempDir
	File folder;

	private HttpServer server;
	private final CloudApiClient client = new CloudApiClient();
	private final AtomicReference<String> query = new AtomicReference<>();
	private final AtomicReference<byte[]> csv = new AtomicReference<>("id,x,y\n2,3,4\n".getBytes(StandardCharsets.UTF_8));

	@BeforeEach
	void start() throws Exception {
		server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
		server.createContext("/csv", exchange -> {
			exchange.sendResponseHeaders(200, csv.get().length);
			try (OutputStream out = exchange.getResponseBody()) {
				out.write(csv.get());
			}
		});
		server.createContext("/v1/projects/p1/my-records.zip", exchange -> {
			query.set(exchange.getRequestURI().getRawQuery());
			byte[] zip = "PK".getBytes(StandardCharsets.UTF_8);
			exchange.getResponseHeaders().add("X-Records", "2");
			exchange.sendResponseHeaders(200, zip.length);
			try (OutputStream out = exchange.getResponseBody()) {
				out.write(zip);
			}
		});
		// Says 1000 bytes, sends 2, and closes: a connection dropped in the middle of the download
		server.createContext("/v1/projects/cut/", exchange -> {
			exchange.getResponseHeaders().add("X-Records", "2");
			exchange.sendResponseHeaders(200, 1000);
			exchange.getResponseBody().write("PK".getBytes(StandardCharsets.UTF_8));
			exchange.getResponseBody().flush();
			exchange.close();
		});
		server.start();
		LocalPropertiesService properties = mock(LocalPropertiesService.class);
		when(properties.getCloudSyncUrl()).thenReturn("http://127.0.0.1:" + server.getAddress().getPort());
		Field field = CloudApiClient.class.getDeclaredField("localPropertiesService");
		field.setAccessible(true);
		field.set(client, properties);
	}

	@AfterEach
	void stop() {
		client.close();
		server.stop(0);
	}

	@Test
	void aWrongFileLeavesTheOneInUseAndAGoodOneReplacesIt() throws IOException {
		File plots = new File(folder, "plots.csv");
		byte[] inUse = "id,x,y\n1,2,3\n".getBytes(StandardCharsets.UTF_8);
		Files.write(plots.toPath(), inUse);

		assertThrows(IOException.class, () -> client.downloadAssignedCsv(new AssignmentInfo("c1", "plots.csv", "bad", "/csv", 1), folder));
		assertArrayEquals(inUse, Files.readAllBytes(plots.toPath()));
		assertEquals(1, folder.list().length, "no partial file is left behind");

		File got = client.downloadAssignedCsv(new AssignmentInfo("c1", "plots.csv", DigestUtils.sha256Hex(csv.get()), "/csv", 1), folder);
		assertEquals(plots.getCanonicalFile(), got);
		assertArrayEquals(csv.get(), Files.readAllBytes(plots.toPath()));
		assertEquals(1, folder.list().length);
	}

	@Test
	void theOwnRecordsAskedForAreNamedInTheLinkAllOfThemWhenTooMany() throws IOException {
		CloudApiClient.Destination cloud = new CloudApiClient.Destination("http://127.0.0.1:" + server.getAddress().getPort(), "p1", "t");
		CloudApiClient.OwnRecords own = client.downloadOwnRecords(cloud, java.util.Arrays.asList("P1,1", "a b"));
		assertEquals("key=P1%2C1&key=a+b", query.get());
		assertEquals(2, own.getCount());
		Files.delete(own.getFile().toPath());
		java.util.List<String> many = new java.util.ArrayList<>();
		for (int i = 0; i <= CloudApiClient.OWN_RECORDS_KEYS; i++) {
			many.add("P" + i);
		}
		Files.delete(client.downloadOwnRecords(cloud, many).getFile().toPath());
		assertEquals(null, query.get());
		Files.delete(client.downloadOwnRecords(cloud).getFile().toPath());
		assertEquals(null, query.get());
	}

	@Test
	void aDownloadCutOffLeavesNoTemporaryFile() throws IOException {
		String base = "http://127.0.0.1:" + server.getAddress().getPort();
		int project = temporaryFiles("ce-cloud-project-");
		int own = temporaryFiles("ce-cloud-own-records-");
		assertThrows(IOException.class, () -> client.downloadCep(base, "cut", "t"));
		assertThrows(IOException.class, () -> client.downloadOwnRecords(new CloudApiClient.Destination(base, "cut", "t")));
		assertEquals(project, temporaryFiles("ce-cloud-project-"));
		assertEquals(own, temporaryFiles("ce-cloud-own-records-"));
	}

	private static int temporaryFiles(String prefix) {
		String[] names = new File(System.getProperty("java.io.tmpdir")).list((dir, name) -> name.startsWith(prefix));
		return names == null ? 0 : names.length;
	}

	@Test
	void aNameTheFileSystemCannotWriteIsWrittenWithItsOtherCharactersReplaced() {
		assertEquals("plots.csv", CloudApiClient.fileNameHere(folder, "plots.csv"));
		// "Calibration – set.csv": as it is where file names are UTF-8, with "_" where they are not (a POSIX locale)
		String name = CloudApiClient.fileNameHere(folder, "Calibration \u2013 set.csv");
		folder.toPath().resolve(name);
		org.junit.jupiter.api.Assertions.assertTrue(name.equals("Calibration \u2013 set.csv") || name.equals("Calibration _ set.csv"), name);
		// Review: a character Windows refuses in a name (the server allows it) is replaced too, so the file can be written
		String round = CloudApiClient.fileNameHere(folder, "Round 2: forests?.csv");
		folder.toPath().resolve(round + ".part");
		org.junit.jupiter.api.Assertions.assertTrue(round.equals("Round 2: forests?.csv") || round.equals("Round 2_ forests_.csv"), round);
	}
}
