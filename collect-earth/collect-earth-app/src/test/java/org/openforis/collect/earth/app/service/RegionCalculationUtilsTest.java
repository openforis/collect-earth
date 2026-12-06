package org.openforis.collect.earth.app.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.RETURNS_DEEP_STUBS;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.openforis.collect.model.CollectSurvey;
import org.openforis.idm.metamodel.EntityDefinition;
import org.openforis.idm.metamodel.NodeDefinition;
import org.openforis.idm.metamodel.NumberAttributeDefinition;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.SingleConnectionDataSource;
import org.springframework.test.util.ReflectionTestUtils;

/** The expansion factors of the IPCC database, from region_areas.csv or areas_per_attribute.csv, on an SQLite database in memory. */
class RegionCalculationUtilsTest {

	@TempDir
	Path project;

	private SingleConnectionDataSource dataSource;
	private JdbcTemplate jdbc;
	private RegionCalculationUtils utils;

	@BeforeEach
	void setUp() {
		dataSource = new SingleConnectionDataSource("jdbc:sqlite::memory:", true);
		jdbc = new JdbcTemplate(dataSource);
		// stratum has no type, so SQLite compares it as strictly as PostgreSQL does: the text '10' is not the number 10
		// the survey mock has every attribute, so the tree and shrub counts are there too
		jdbc.execute("CREATE TABLE plot (id INTEGER, region TEXT, plot_file TEXT, stratum, land_use_category TEXT,"
				+ " tree_count INTEGER, many_trees TEXT, shrub_count INTEGER, many_shrubs TEXT)");

		utils = new RegionCalculationUtils();
		utils.localPropertiesService = mock(LocalPropertiesService.class);
		when(utils.localPropertiesService.getProjectFolder()).thenReturn(project.toString());
		SchemaService schemaService = mock(SchemaService.class);
		when(schemaService.getSchemaPrefix(ExportType.IPCC)).thenReturn("");
		ReflectionTestUtils.setField(utils, "schemaService", schemaService);

		utils.earthSurveyService = mock(EarthSurveyService.class);
		EntityDefinition plot = mock(EntityDefinition.class);
		when(plot.getChildDefinition("stratum")).thenReturn(mock(NumberAttributeDefinition.class));
		when(utils.earthSurveyService.getRootEntityDefinition()).thenReturn(plot);
		CollectSurvey survey = mock(CollectSurvey.class, RETURNS_DEEP_STUBS);
		when(survey.getSchema().findNodeDefinition(any())).thenReturn(mock(NodeDefinition.class));
		when(utils.earthSurveyService.getCollectSurvey()).thenReturn(survey);
	}

	@AfterEach
	void tearDown() {
		dataSource.destroy();
	}

	private void write(String name, String content) throws Exception {
		Files.write(project.resolve(name), content.getBytes(StandardCharsets.UTF_8));
	}

	private float factor(int id) {
		return jdbc.queryForObject("SELECT expansion_factor FROM plot WHERE id=?", Float.class, id);
	}

	@Test
	void aBlankLineOfTheRegionAreasDoesNotStopTheRegionsAfterIt() throws Exception {
		jdbc.execute("INSERT INTO plot (id, region, land_use_category) VALUES (1, 'north', 'F'), (2, 'south', 'F')");
		write("region_areas.csv", "north,file.csv,100\n\nsouth,file2.csv,50\n");

		utils.handleRegionCalculation(ExportType.IPCC, jdbc);

		assertEquals(100f, factor(1));
		assertEquals(50f, factor(2));
	}

	@Test
	void theRegionAreasCountThePlotsWithoutACategory() throws Exception {
		jdbc.execute("INSERT INTO plot (id, region, land_use_category) VALUES (1, 'north', 'F'), (2, 'north', 'F'), (3, 'north', NULL), (4, 'north', 'noData')");
		write("region_areas.csv", "north,file.csv,90\n");

		utils.handleRegionCalculation(ExportType.IPCC, jdbc);

		// the 90 ha shared by the 3 plots that get a factor, so their total is the region's area
		assertEquals(30f, factor(1));
		assertEquals(30f, factor(3));
		assertEquals(0f, factor(4));
	}

	@Test
	void anErrorInTheCalculationIsNotHidden() throws Exception {
		jdbc.execute("ALTER TABLE plot DROP COLUMN region");
		write("region_areas.csv", "north,file.csv,100\n");

		assertThrows(IllegalStateException.class, () -> utils.handleRegionCalculation(ExportType.IPCC, jdbc));
	}

	@Test
	void theAreasPerAttributeMatchNumbersAndLeaveOutThePlotsWithoutData() throws Exception {
		jdbc.execute("INSERT INTO plot (id, stratum, land_use_category) VALUES (1, 10, 'F'), (2, 10, 'F'), (3, 10, 'noData'), (4, 10, NULL)");
		write("areas_per_attribute.csv", "stratum,area\n10,90\n");

		utils.handleRegionCalculation(ExportType.IPCC, jdbc);

		// 90 ha over the 3 plots with data ( the one without a category included ), none for the noData one
		assertEquals(30f, factor(1));
		assertEquals(30f, factor(4));
		assertEquals(0f, factor(3));
		assertEquals(0f, jdbc.queryForObject("SELECT plot_weight FROM plot WHERE id=3", Float.class));
	}

	@Test
	void noAreasFileLeavesTheFactorsEmpty() {
		jdbc.execute("INSERT INTO plot (id, region) VALUES (1, 'north')");
		utils.handleRegionCalculation(ExportType.IPCC, jdbc);
		assertEquals(null, jdbc.queryForObject("SELECT expansion_factor FROM plot WHERE id=1", Float.class));
		assertEquals(false, new File(project.toFile(), "region_areas.csv").exists());
	}
}
