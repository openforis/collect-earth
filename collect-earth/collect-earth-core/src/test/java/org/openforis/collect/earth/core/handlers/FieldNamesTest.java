package org.openforis.collect.earth.core.handlers;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.LinkedHashMap;
import java.util.Map;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.openforis.collect.model.CollectRecord;
import org.openforis.collect.model.CollectSurvey;
import org.openforis.collect.model.CollectSurveyContext;
import org.openforis.collect.model.RecordUpdater;
import org.openforis.idm.metamodel.EntityDefinition;
import org.openforis.idm.metamodel.FileAttributeDefinition;
import org.openforis.idm.metamodel.NumberAttributeDefinition;
import org.openforis.idm.metamodel.NumericAttributeDefinition.Type;
import org.openforis.idm.metamodel.Schema;
import org.openforis.idm.metamodel.TextAttributeDefinition;
import org.openforis.idm.model.Attribute;
import org.openforis.idm.model.Entity;
import org.openforis.idm.model.IntegerValue;
import org.openforis.idm.model.TextValue;
import org.openforis.idm.model.Time;

/** The names and values of the form's fields, as balloons and forms of every version send them */
class FieldNamesTest {

	private final BalloonInputFieldsUtils balloonInputFieldsUtils = new BalloonInputFieldsUtils();
	private Entity plot;

	@BeforeEach
	void createPlot() {
		CollectSurvey survey = new CollectSurveyContext().createSurvey();
		survey.setName("test");
		Schema schema = survey.getSchema();

		EntityDefinition plotDefinition = schema.createEntityDefinition();
		plotDefinition.setName("plot");
		schema.addRootEntityDefinition(plotDefinition);
		for (String name : new String[] { "notes", "land_use", "land_use_2000" }) {
			TextAttributeDefinition text = schema.createTextAttributeDefinition();
			text.setName(name);
			plotDefinition.addChildDefinition(text);
		}
		TextAttributeDefinition tags = schema.createTextAttributeDefinition();
		tags.setName("tags");
		tags.setMultiple(true);
		plotDefinition.addChildDefinition(tags);
		NumberAttributeDefinition rangeMin = schema.createNumberAttributeDefinition();
		rangeMin.setName("range_min");
		rangeMin.setType(Type.INTEGER);
		plotDefinition.addChildDefinition(rangeMin);
		FileAttributeDefinition photo = schema.createFileAttributeDefinition();
		photo.setName("photo");
		plotDefinition.addChildDefinition(photo);

		EntityDefinition tree = schema.createEntityDefinition();
		tree.setName("tree");
		tree.setMultiple(true);
		plotDefinition.addChildDefinition(tree);
		NumberAttributeDefinition height = schema.createNumberAttributeDefinition();
		height.setName("height");
		height.setType(Type.INTEGER);
		tree.addChildDefinition(height);
		FileAttributeDefinition treePhoto = schema.createFileAttributeDefinition();
		treePhoto.setName("tree_photo");
		tree.addChildDefinition(treePhoto);

		CollectRecord record = new CollectRecord(survey, null, "plot");
		new RecordUpdater().initializeNewRecord(record);
		plot = record.getRootEntity();
	}

	private Map<String, String> save(String parameterName, String value) {
		Map<String, String> parameters = new LinkedHashMap<>();
		parameters.put(parameterName, value);
		Map<String, String> invalidValues = new LinkedHashMap<>();
		balloonInputFieldsUtils.saveToEntity(parameters, plot, false, invalidValues);
		return invalidValues;
	}

	private static Object value(Entity entity, String name) {
		Attribute<?, ?> attribute = (Attribute<?, ?>) entity.getChild(name);
		return attribute == null ? null : attribute.getValue();
	}

	private String text(String name) {
		TextValue value = (TextValue) value(plot, name);
		return value == null ? null : value.getValue();
	}

	@Test
	void aDollarIsPartOfTheAnswerAndOnlyAPlaceholderIsLeftOut() {
		save("collect_text_notes", "Cost $50");
		assertEquals("Cost $50", text("notes"));

		save("collect_text_notes", "$[EXTRA_notes]");
		assertEquals("Cost $50", text("notes"), "a placeholder Google Earth did not fill");
	}

	@Test
	void aMissingValueDoesNotStopTheOthers() {
		Map<String, String> parameters = new LinkedHashMap<>();
		parameters.put("collect_text_land_use", null);
		parameters.put("collect_text_notes", "seen");
		balloonInputFieldsUtils.saveToEntity(parameters, plot, false, new LinkedHashMap<>());
		assertEquals("seen", text("notes"));
	}

	@Test
	void anAttributeWhoseNameEndsInDigitsIsThatAttribute() {
		save("collect_text_land_use_2000", "forest");
		assertEquals("forest", text("land_use_2000"));
		assertNull(text("land_use"));

		// a numbered value of an attribute that has no such name, as before
		save("collect_text_notes_1", "first");
		assertEquals("first", text("notes"));
	}

	@Test
	void anIntegerNamedLikeARangeIsAnInteger() {
		assertTrue(save("collect_integer_range_min", "5").isEmpty());
		assertEquals(5, ((IntegerValue) value(plot, "range_min")).getValue());
	}

	@Test
	void aSingleAnswerKeepsTheSeparator() {
		save("collect_text_notes", "before===after");
		assertEquals("before===after", text("notes"));
	}

	@Test
	void aMistypedNumberInARowIsReportedUnderItsField() {
		Map<String, String> invalidValues = save("collect_entity_tree[1].integer_height", "abc");
		assertTrue(invalidValues.containsKey("collect_entity_tree[1].integer_height"), invalidValues.toString());
	}

	@Test
	void aRowAnsweredBeforeTheOnesAboveItIsItsOwnRow() {
		save("collect_entity_tree[3].integer_height", "7");
		assertEquals(3, plot.getCount("tree"));
		assertNull(height(0));
		assertEquals(7, height(2));

		save("collect_entity_tree[2].integer_height", "4");
		assertEquals(3, plot.getCount("tree"));
		assertEquals(4, height(1));
	}

	private Integer height(int row) {
		IntegerValue value = (IntegerValue) value((Entity) plot.getChild("tree", row), "height");
		return value == null ? null : value.getValue();
	}

	@Test
	void everyRowOfATableHasItsFields() {
		save("collect_entity_tree[12].integer_height", "9");
		Map<String, ?> fields = balloonInputFieldsUtils.extractFieldInfoByParameterName((CollectRecord) plot.getRecord(), null,
				"en", null);
		assertTrue(fields.containsKey("collect_entity_tree[12].integer_height"), "the 11th row and after had none");
		assertTrue(fields.containsKey("collect_entity_tree[1].integer_height"));
	}

	@Test
	void theKeyOfATableRowCanBeAnyCode() {
		EntityHandler handler = new EntityHandler(balloonInputFieldsUtils);
		assertEquals("integer_share", handler.extractNestedAttributeParameterName("entity_soil[1.5].integer_share"));
		assertEquals("integer_share", handler.extractNestedAttributeParameterName("entity_soil[open forest].integer_share"));
	}

	@Test
	void everyValueOfAMultipleAttributeIsReadAfterAnEmptyFirstOne() {
		RecordUpdater updater = new RecordUpdater();
		TextAttributeDefinition tags = (TextAttributeDefinition) plot.getDefinition().getChildDefinition("tags");
		updater.addAttribute(plot, "tags", null);
		updater.addAttribute(plot, "tags", new TextValue("a"));
		updater.addAttribute(plot, "tags", new TextValue("b"));
		assertEquals(3, plot.getCount(tags));

		save("collect_entity_tree[1].integer_height", "2");
		Map<String, String> values = assertDoesNotThrow(() -> balloonInputFieldsUtils.getValuesByHtmlParameters(plot),
				"a file in the plot and in a row has no field, and failed every save");
		assertEquals("a===b", values.get("collect_text_tags"));
		assertEquals("2", values.get("collect_entity_tree[1].integer_height"));
	}

	@Test
	void numbersAreStoredAsTypedOrRefused() {
		IntegerAttributeHandler integers = new IntegerAttributeHandler();
		assertEquals(12, integers.createValue("12.7").getValue(), "a decimal is cut, as before");
		assertEquals(-3, integers.createValue("-3").getValue());
		assertThrows(NumberFormatException.class, () -> integers.createValue("2147483648"));
		assertThrows(NumberFormatException.class, () -> integers.createValue("NaN"));
		RealAttributeHandler reals = new RealAttributeHandler();
		assertThrows(NumberFormatException.class, () -> reals.createValue("NaN"));
		assertThrows(NumberFormatException.class, () -> reals.createValue("Infinity"));
	}

	@Test
	void aTimeIsHoursAndMinutes() {
		assertEquals("09:05", new TimeAttributeHandler().getParameterValue(new Time(9, 5)));
		assertNull(new TimeAttributeHandler().getParameterValue(null));
	}
}
