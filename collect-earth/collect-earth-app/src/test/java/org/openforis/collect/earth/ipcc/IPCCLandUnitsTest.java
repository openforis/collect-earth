package org.openforis.collect.earth.ipcc;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.openforis.collect.earth.ipcc.controller.LandUseSubdivisionUtils;
import org.openforis.collect.earth.ipcc.model.AbstractLandUseSubdivision;
import org.openforis.collect.earth.ipcc.model.ClimateStratumObject;
import org.openforis.collect.earth.ipcc.model.CroplandSubdivision;
import org.openforis.collect.earth.ipcc.model.CroplandTypeEnum;
import org.openforis.collect.earth.ipcc.model.EcozoneStratumObject;
import org.openforis.collect.earth.ipcc.model.ForestSubdivision;
import org.openforis.collect.earth.ipcc.model.ForestTypeEnum;
import org.openforis.collect.earth.ipcc.model.GrasslandSubdivision;
import org.openforis.collect.earth.ipcc.model.LandUseCategoryEnum;
import org.openforis.collect.earth.ipcc.model.LandUseSubdivisionStratified;
import org.openforis.collect.earth.ipcc.model.ManagementTypeEnum;
import org.openforis.collect.earth.ipcc.model.SoilStratumObject;
import org.openforis.collect.earth.ipcc.model.VegetationTypeEnum;
import org.openforis.collect.earth.ipcc.serialize.LrtLandUnit;
import org.openforis.collect.earth.ipcc.serialize.LrtLandUnitHistoryRecord;
import org.openforis.collect.earth.ipcc.serialize.LrtRegion;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.datasource.SingleConnectionDataSource;
import org.springframework.test.util.ReflectionTestUtils;

/** The land units of the GHGi file, built from the rows of the plots grouped by their changes. */
class IPCCLandUnitsTest {

	private final IPCCDataExportTimeSeriesToTool tool = new IPCCDataExportTimeSeriesToTool();
	private final ClimateStratumObject climate = new ClimateStratumObject("1", "TRW", "");
	private final SoilStratumObject soil = new SoilStratumObject("1", "HAC", "");
	private final EcozoneStratumObject rainForest = new EcozoneStratumObject("1", "TAr", "");
	private final EcozoneStratumObject dryForest = new EcozoneStratumObject("2", "TAwb", "");

	private final ForestSubdivision forest = new ForestSubdivision("NF", "Natural forest", ManagementTypeEnum.MANAGED, 1, ForestTypeEnum.OTHER_CONIF);
	private final CroplandSubdivision cropland = new CroplandSubdivision("AC", "Annual crops", CroplandTypeEnum.ANNUAL, 1);
	private final GrasslandSubdivision pasture = new GrasslandSubdivision("PA", "Pasture", ManagementTypeEnum.MANAGED, 1, VegetationTypeEnum.SV);
	private final GrasslandSubdivision savanna = new GrasslandSubdivision("SA", "Savanna", ManagementTypeEnum.UNMANAGED, 2, VegetationTypeEnum.SV);

	@SuppressWarnings({ "unchecked", "rawtypes" })
	private final LandUseSubdivisionStratified<?> croplandStratum = new LandUseSubdivisionStratified(LandUseCategoryEnum.C, cropland, climate, soil, 2001);
	@SuppressWarnings({ "unchecked", "rawtypes" })
	private final LandUseSubdivisionStratified<?> pastureStratum = new LandUseSubdivisionStratified(LandUseCategoryEnum.G, pasture, climate, soil, 3001);
	@SuppressWarnings({ "unchecked", "rawtypes" })
	private final LandUseSubdivisionStratified<?> savannaStratum = new LandUseSubdivisionStratified(LandUseCategoryEnum.G, savanna, climate, soil, 3002);
	@SuppressWarnings({ "unchecked", "rawtypes" })
	private final LandUseSubdivisionStratified<?> rainForestStratum = new LandUseSubdivisionStratified(LandUseCategoryEnum.F, forest, climate, soil, rainForest, 1001);
	@SuppressWarnings({ "unchecked", "rawtypes" })
	private final LandUseSubdivisionStratified<?> dryForestStratum = new LandUseSubdivisionStratified(LandUseCategoryEnum.F, forest, climate, soil, dryForest, 1002);

	@BeforeEach
	void strata() {
		ReflectionTestUtils.setField(tool, "subdivisionsStrata",
				Arrays.asList(rainForestStratum, dryForestStratum, croplandStratum, pastureStratum, savannaStratum));
		ReflectionTestUtils.setField(tool, "ecozones", Arrays.asList(rainForest, dryForest));
		ReflectionTestUtils.setField(tool, "startYear", 2000);
		ReflectionTestUtils.setField(tool, "endYear", 2001);
		LandUseSubdivisionUtils.setLandUseSubdivisions(Arrays.<AbstractLandUseSubdivision>asList(forest, cropland, pasture, savanna));
	}

	@AfterEach
	void noSubdivisions() {
		LandUseSubdivisionUtils.setLandUseSubdivisions(null);
	}

	@Test
	void aChangeOfSubdivisionPointsToTheLandCategory() throws Exception {
		Map<String, Object> row = row("GG", "PA");
		row.put(IPCCSurveyAdapter.TEMPLATE_LAND_USE_SUBDIVISION_YEAR_CHANGED, 2010);
		row.put(IPCCSurveyAdapter.TEMPLATE_LAND_USE_INITIAL_SUBDIVISION, "SA");
		LrtLandUnit unit = map(pastureStratum, row);
		assertEquals(LandUseCategoryEnum.G.getId(), unit.getLtIdPrev(), "the grassland category, not its management");
		assertEquals(3002, unit.getCltIdPrev());
		assertEquals(2010, unit.getConvYear());
	}

	@Test
	void aStablePlotWithoutYearsHasNoConversion() throws Exception {
		LrtLandUnit unit = map(pastureStratum, row("GG", "PA"));
		assertEquals(-2, unit.getConvYear());
		assertEquals(-200, unit.getLtIdPrev());
	}

	@Test
	void theForestBeforeIsTheOneOfThePlotsEcozone() throws Exception {
		Map<String, Object> row = row("FC", "AC");
		row.put(IPCCSurveyAdapter.TEMPLATE_LAND_USE_INITIAL_SUBDIVISION, "NF");
		row.put("PREVIOUS_GEZ", 2);
		LrtLandUnit unit = map(croplandStratum, row);
		assertEquals(1002, unit.getCltIdPrev(), "the dry forest, not the first forest found");
		assertEquals(-2, unit.getConvYear(), "no year of change, not year 0");
	}

	@Test
	void aChangeFromAnUnknownStratumIsSkippedWithoutEndingTheExport() throws Exception {
		Map<String, Object> row = row("GC", "AC");
		row.put(IPCCSurveyAdapter.TEMPLATE_LAND_USE_SUBCATEGORY_YEAR_CHANGED, 2012);
		row.put(IPCCSurveyAdapter.TEMPLATE_LAND_USE_INITIAL_SUBDIVISION, "-1");
		assertNull(map(croplandStratum, row));
		assertEquals(5.0, (double) ReflectionTestUtils.getField(tool, "excludedArea"));
	}

	@Test
	void theChangeBeforeThePreviousOneIsInTheHistory() throws Exception {
		Map<String, Object> row = row("GC", "AC");
		row.put(IPCCSurveyAdapter.TEMPLATE_LAND_USE_SUBCATEGORY_YEAR_CHANGED, 2012);
		row.put(IPCCSurveyAdapter.TEMPLATE_LAND_USE_INITIAL_SUBDIVISION, "PA");
		row.put(IPCCSurveyAdapter.TEMPLATE_SECOND_LU_CHANGE, true);
		row.put(IPCCSurveyAdapter.TEMPLATE_SECOND_LU_CONVERSION, "F");
		row.put(IPCCSurveyAdapter.TEMPLATE_SECOND_LU_CONVERSION_YEAR, 2005);
		row.put(IPCCSurveyAdapter.TEMPLATE_LAND_USE_SECOND_SUBDIVISION, "NF");
		row.put("PREVIOUS_GEZ", 1);
		LrtLandUnit unit = map(croplandStratum, row);
		assertEquals(3001, unit.getCltIdPrev());
		List<LrtLandUnitHistoryRecord> history = unit.getHistory().getLrtLandUnitHistoryRecord();
		assertEquals(1, history.size());
		assertEquals(LandUseCategoryEnum.F.getId(), history.get(0).getLtIdPrev());
		assertEquals(1001, history.get(0).getCltIdPrev());
		assertEquals(2005, history.get(0).getConvYear());
		assertTrue(unit.getUnitCode().contains("F-2005-NF"), "the second change in the code of the unit");
	}

	@Test
	void theNoDataStratumFindsThePlotsWithAnEmptyOrUnknownSoil() {
		JdbcTemplate jdbc = new JdbcTemplate(new SingleConnectionDataSource("jdbc:sqlite::memory:", true));
		jdbc.execute("CREATE TABLE plot ( land_use_subcategory TEXT, land_use_subcategory_year_of_change INTEGER, "
				+ "land_use_subdivision TEXT, land_use_subdivision_year_of_change INTEGER, land_use_initial_subdivision TEXT, "
				+ "second_lu_subdivision TEXT, second_lu_change BOOLEAN, second_lu_conversion TEXT, second_lu_conversion_year INTEGER, "
				+ "ipcc_previous_category TEXT, ipcc_oldest_category TEXT, ipcc_current_category TEXT, ipcc_current_subdivision TEXT, "
				+ "gez TEXT, soil TEXT, climate TEXT, region TEXT, actively_saved INTEGER, round INTEGER, expansion_factor REAL )");
		String insert = "INSERT INTO plot VALUES ( ?, ?, 'AC', NULL, ?, NULL, 0, NULL, NULL, ?, ?, 'C', 'AC', ?, ?, '1', NULL, 1, 1, ? )";
		jdbc.update(insert, "FC", 2012, "NF", "F", "F", "2", "9", 10.0); // a soil of no known type
		jdbc.update(insert, "CC", null, "-1", "C", "C", "1", "1", 7.0);
		jdbc.update(insert, "CC", null, "-1", "C", "C", "1", null, 3.0); // no soil
		@SuppressWarnings({ "unchecked", "rawtypes" })
		LandUseSubdivisionStratified<?> croplandNoSoil = new LandUseSubdivisionStratified(LandUseCategoryEnum.C, cropland, climate, SoilStratumObject.NODATA, 2002);
		@SuppressWarnings({ "unchecked", "rawtypes" })
		LandUseSubdivisionStratified<?> dryForestNoSoil = new LandUseSubdivisionStratified(LandUseCategoryEnum.F, forest, climate, SoilStratumObject.NODATA, dryForest, 1003);
		ReflectionTestUtils.setField(tool, "subdivisionsStrata", Arrays.asList(rainForestStratum, dryForestStratum, dryForestNoSoil, croplandStratum, croplandNoSoil));
		ReflectionTestUtils.setField(tool, "jdbcTemplate", jdbc);
		ReflectionTestUtils.setField(tool, "schemaName", "");
		ReflectionTestUtils.setField(tool, "stratifyByRegion", "region");
		ReflectionTestUtils.setField(tool, "climates", Arrays.asList(climate));
		ReflectionTestUtils.setField(tool, "soils", Arrays.asList(soil));

		List<LrtLandUnit> units = ReflectionTestUtils.invokeMethod(tool, "generateLandUnits", new LrtRegion(), croplandNoSoil);
		assertEquals(2, units.size(), "the plot of unknown soil and the one with none, not the one of a known soil");
		assertEquals(10.0, units.get(0).getAreas().getArea().get(0).getValue());
		assertEquals(1003, units.get(0).getCltIdPrev(), "the forest of the plot's ecozone");
		assertEquals(3.0, units.get(1).getAreas().getArea().get(0).getValue());

		units = ReflectionTestUtils.invokeMethod(tool, "generateLandUnits", new LrtRegion(), croplandStratum);
		assertEquals(1, units.size());
		assertEquals(7.0, units.get(0).getAreas().getArea().get(0).getValue());

		// Forest before the previous change: its stratum is made too, for the history of the land unit to point to
		jdbc.update("INSERT INTO plot VALUES ( 'GC', 2012, 'AC', NULL, 'PA', 'NF', 1, 'F', 2005, 'G', 'F', 'C', 'AC', '1', '1', '1', NULL, 1, 1, 4 )");
		IPCCLandUses landUses = mock(IPCCLandUses.class);
		when(landUses.getLandUseSubdivisions()).thenReturn(Arrays.<AbstractLandUseSubdivision>asList(forest, cropland, pasture, savanna));
		ReflectionTestUtils.setField(tool, "landUses", landUses);
		ReflectionTestUtils.setField(tool, "subdivisionsStrata", new ArrayList<>());
		List<LandUseSubdivisionStratified<?>> forests = ReflectionTestUtils.invokeMethod(tool, "getClimateSoilLandUseCombination", LandUseCategoryEnum.F);
		assertEquals(2, forests.size(), "the forest before the change to cropland, and the one before the change to grassland");
		assertEquals(SoilStratumObject.NODATA, forests.get(0).getSoil());
		assertEquals(dryForest, forests.get(0).getEcozone());
		assertEquals(soil, forests.get(1).getSoil());
		assertEquals(rainForest, forests.get(1).getEcozone());
		assertTrue(!forests.get(0).getId().equals(forests.get(1).getId()));
	}

	private static Map<String, Object> row(String subcategory, String subdivision) {
		Map<String, Object> row = new HashMap<>();
		row.put(IPCCSurveyAdapter.TEMPLATE_LAND_USE_SUBCATEGORY, subcategory);
		row.put(IPCCSurveyAdapter.TEMPLATE_LAND_USE_SUBDIVISION, subdivision);
		row.put("AREAS_SUM", 5.0);
		return row;
	}

	private LrtLandUnit map(LandUseSubdivisionStratified<?> stratum, Map<String, Object> values) throws SQLException {
		RowMapper<LrtLandUnit> mapper = tool.getLandUnitsRowMapper(stratum);
		return mapper.mapRow(resultSet(values), 0);
	}

	/** A row read as JDBC does: an empty number is 0, which only wasNull tells apart */
	private static ResultSet resultSet(Map<String, Object> values) throws SQLException {
		ResultSet rs = mock(ResultSet.class);
		Object[] last = new Object[1];
		when(rs.getString(anyString())).thenAnswer(i -> {
			last[0] = values.get(i.getArgument(0));
			return last[0] == null ? null : last[0].toString();
		});
		when(rs.getInt(anyString())).thenAnswer(i -> {
			last[0] = values.get(i.getArgument(0));
			return last[0] == null ? 0 : ((Number) last[0]).intValue();
		});
		when(rs.getDouble(anyString())).thenAnswer(i -> {
			last[0] = values.get(i.getArgument(0));
			return last[0] == null ? 0d : ((Number) last[0]).doubleValue();
		});
		when(rs.getBoolean(anyString())).thenAnswer(i -> {
			last[0] = values.get(i.getArgument(0));
			return Boolean.TRUE.equals(last[0]);
		});
		when(rs.wasNull()).thenAnswer(i -> last[0] == null);
		return rs;
	}
}
