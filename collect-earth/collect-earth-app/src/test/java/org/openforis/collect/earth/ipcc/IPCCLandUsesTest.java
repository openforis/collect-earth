package org.openforis.collect.earth.ipcc;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.io.InputStream;
import java.util.List;
import java.util.stream.Collectors;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.openforis.collect.earth.app.service.EarthSurveyService;
import org.openforis.collect.earth.app.service.jobs.JobRefusal;
import org.openforis.collect.earth.core.rdb.RelationalSchemaContext;
import org.openforis.collect.model.CollectSurvey;
import org.openforis.collect.model.CollectSurveyContext;
import org.openforis.collect.persistence.xml.CollectSurveyIdmlBinder;
import org.openforis.collect.relational.model.Column;
import org.openforis.collect.relational.model.RelationalSchema;
import org.openforis.collect.relational.model.RelationalSchemaGenerator;
import org.openforis.collect.relational.model.Table;
import org.openforis.idm.metamodel.CodeList;
import org.springframework.test.util.ReflectionTestUtils;

/**
 * Where the IPCC export reads the land use subdivisions of a survey from: the tables Collect generates for its land use
 * list. They were named here as land_use_subdivision_code with a column land_use_use_code_id, which a survey whose
 * subdivisions level has another name does not have (Sentry, 2.0.4: "no such column: land_use_use_code_id").
 */
class IPCCLandUsesTest {

	private final EarthSurveyService surveys = mock(EarthSurveyService.class);
	private final IPCCLandUses landUses = new IPCCLandUses();
	private CollectSurvey survey;

	@BeforeEach
	void withTheSurvey() throws Exception {
		ReflectionTestUtils.setField(landUses, "earthSurveyService", surveys);
		// land_use (levels use, subdivision) and land_use_subcategory, the older naming
		try (InputStream is = getClass().getResourceAsStream("/test_survey.idm.xml")) {
			survey = (CollectSurvey) new CollectSurveyIdmlBinder(new CollectSurveyContext()).unmarshal(is, true);
		}
		when(surveys.getCollectSurvey()).thenReturn(survey);
	}

	private CodeList landUse() {
		return survey.getCodeList("land_use");
	}

	@Test
	void theSurveysLandUsesAreReadAsBefore() throws Exception {
		landUses.initializeCodeListValues();
		assertArrayEquals(new String[] { "land_use_use_code", "land_use_use", "land_use_use_code_id", "land_use_subdivision_code",
				"land_use_subdivision", "land_use_subdivision_label" }, landUses.tableNames());
		assertCollectGeneratesThem();
	}

	@Test
	void theSubdivisionsAreTheLevelAfterTheCategoriesWhateverItsName() throws Exception {
		landUse().getHierarchy().get(1).setName("subclass");
		landUses.initializeCodeListValues();
		assertArrayEquals(new String[] { "land_use_use_code", "land_use_use", "land_use_use_code_id", "land_use_subclass_code",
				"land_use_subclass", "land_use_subclass_label" }, landUses.tableNames());
		assertCollectGeneratesThem();
	}

	@Test
	void theCategoriesMayBeCalledCategory() throws Exception {
		landUse().getHierarchy().get(0).setName("category");
		landUses.initializeCodeListValues();
		assertEquals("land_use_category_code", landUses.tableNames()[0]);
		assertCollectGeneratesThem();
	}

	@Test
	void aLandUseListWithoutSubdivisionsIsSaidSoAndNotReported() {
		landUse().removeLevel(1);
		JobRefusal refused = assertThrows(JobRefusal.class, landUses::initializeCodeListValues);
		assertTrue(refused.getMessage().contains("no level of land use subdivisions"), refused.getMessage());
	}

	@Test
	void aLandUseListWithoutCategoriesIsSaidSo() {
		landUse().getHierarchy().get(0).setName("class");
		JobRefusal refused = assertThrows(JobRefusal.class, landUses::initializeCodeListValues);
		assertTrue(refused.getMessage().contains("no level of land use categories"), refused.getMessage());
	}

	@Test
	void aSurveyWithoutLandUsesIsRefusedAfterOneWithThem() {
		landUses.initializeCodeListValues();
		assertEquals("land_use", landUses.CODE_LIST_LAND_USE);

		when(surveys.getCollectSurvey()).thenReturn(mock(CollectSurvey.class));
		assertThrows(JobRefusal.class, landUses::initializeCodeListValues);
	}

	/** The names are Collect's own: the tables and columns it generates, with the configuration of Collect Earth's database */
	private void assertCollectGeneratesThem() throws Exception {
		String[] names = landUses.tableNames();
		RelationalSchema schema = new RelationalSchemaGenerator(new RelationalSchemaContext().getRdbConfig()).generateSchema(survey, "ipcc");
		assertColumns(schema, names[0], names[1], names[2]);
		// the subdivisions' link to their category is the categories' key
		assertColumns(schema, names[3], names[4], names[5], names[2]);
	}

	private static void assertColumns(RelationalSchema schema, String table, String... columns) {
		Table<?> found = schema.getTable(table);
		assertTrue(found != null, "no table " + table + " in " + schema.getTables().stream().map(Table::getName).collect(Collectors.toList()));
		List<String> names = found.getColumns().stream().map(Column::getName).collect(Collectors.toList());
		for (String column : columns) {
			assertTrue(names.contains(column), table + " has no column " + column + ": " + names);
		}
	}
}
