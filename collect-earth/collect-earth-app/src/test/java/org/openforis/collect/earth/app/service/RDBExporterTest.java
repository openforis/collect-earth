package org.openforis.collect.earth.app.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import java.nio.file.Path;

import org.apache.commons.dbcp2.BasicDataSource;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.openforis.collect.relational.CollectRDBPublisher;
import org.openforis.idm.metamodel.Survey;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.util.ReflectionTestUtils;

/** The IPCC database emptied before each export, on an SQLite file whose pool keeps its connections open. */
class RDBExporterTest {

	@TempDir
	Path folder;

	private BasicDataSource dataSource;
	private RDBExporter exporter;

	@BeforeEach
	void setUp() {
		dataSource = new BasicDataSource();
		dataSource.setDriverClassName("org.sqlite.JDBC");
		dataSource.setUrl("jdbc:sqlite:" + folder.resolve("ipcc.db"));
		exporter = new RDBExporter();
		ReflectionTestUtils.setField(exporter, "rdbDataSourceIpcc", dataSource);
		exporter.setExportTypeUsed(ExportType.IPCC);
		exporter.localPropertiesService = mock(LocalPropertiesService.class);
		when(exporter.localPropertiesService.isUsingSqliteDB()).thenReturn(true);
		exporter.collectRDBPublisher = mock(CollectRDBPublisher.class);
	}

	@AfterEach
	void tearDown() throws Exception {
		dataSource.close();
	}

	@Test
	void thePreviousExportIsEmptiedThroughThePool() {
		JdbcTemplate jdbc = exporter.getJdbcTemplate();
		jdbc.execute("CREATE TABLE plot (id INTEGER PRIMARY KEY AUTOINCREMENT, \"land use\" TEXT)");
		jdbc.execute("CREATE VIEW plots AS SELECT * FROM plot");
		jdbc.execute("INSERT INTO plot (\"land use\") VALUES ('F')");

		exporter.cleanSqlLiteDb();

		assertEquals(Integer.valueOf(0), jdbc.queryForObject(
				"SELECT count(*) FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%'", Integer.class));
		assertTrue(folder.resolve("ipcc.db").toFile().exists());
		// the pool's connections still work on the same file
		jdbc.execute("CREATE TABLE plot (id INTEGER)");
	}

	@Test
	void aCancelledExportIsNotPostProcessed() throws Exception {
		AnalysisProgress progress = mock(AnalysisProgress.class);
		when(progress.isUserCancelled()).thenReturn(true);
		RDBPostProcessor post = mock(RDBPostProcessor.class);
		Survey survey = mock(Survey.class);
		when(survey.getName()).thenReturn("survey");

		assertFalse(exporter.exportDataToRDB(survey, ExportType.IPCC, progress, post));
		verifyNoInteractions(post);
	}
}
