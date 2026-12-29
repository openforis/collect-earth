package org.openforis.collect.earth.core.handlers;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.openforis.collect.manager.CodeListManager;
import org.openforis.collect.model.CollectRecord;
import org.openforis.collect.model.CollectSurvey;
import org.openforis.collect.model.CollectSurveyContext;
import org.openforis.collect.model.RecordUpdater;
import org.openforis.collect.model.validation.CollectValidator;
import org.openforis.idm.metamodel.CodeAttributeDefinition;
import org.openforis.idm.metamodel.CodeList;
import org.openforis.idm.metamodel.CodeListItem;
import org.openforis.idm.metamodel.EntityDefinition;
import org.openforis.idm.metamodel.Schema;
import org.openforis.idm.metamodel.TextAttributeDefinition;
import org.openforis.idm.model.CodeAttribute;
import org.openforis.idm.model.Entity;
import org.openforis.idm.model.TextAttribute;
import org.openforis.idm.model.expression.ExpressionFactory;

/**
 * The rows of an enumerated entity (one per item of a list, the item's code as their key) a record does not have: one
 * saved before the item was added to the list. Sentry had 130 reports of "Enumerated entity expected but not found:
 * cambios[1]" from projects with their own form: the field of that row could be neither read nor saved.
 */
class EnumeratedRowsTest {

	private final BalloonInputFieldsUtils balloonInputFieldsUtils = new BalloonInputFieldsUtils();
	private final EntityHandler handler = new EntityHandler(balloonInputFieldsUtils);
	private Entity plot;

	@BeforeEach
	void createPlotWithoutTheRowOfItemOne() {
		// As the application's: the validator reads a code's item (an enumerated row's key is validated as it is set)
		QualifiedCodesTest.InMemoryCodeListService codeLists = new QualifiedCodesTest.InMemoryCodeListService();
		CollectValidator validator = new CollectValidator();
		validator.setCodeListManager(new CodeListManager() {
			@Override
			public <T extends CodeListItem> T loadItemByAttribute(CodeAttribute attribute) {
				return codeLists.loadItem(attribute);
			}
		});
		CollectSurvey survey = new CollectSurveyContext(new ExpressionFactory(), validator, codeLists).createSurvey();
		survey.setName("test");
		Schema schema = survey.getSchema();
		CodeList kinds = survey.createCodeList();
		kinds.setName("change_kinds");
		for (String code : new String[] { "1", "2" }) {
			CodeListItem item = kinds.createItem(1);
			item.setCode(code);
			item.setLabel("en", "Change " + code);
			kinds.addItem(item);
		}
		survey.addCodeList(kinds);

		EntityDefinition plotDefinition = schema.createEntityDefinition();
		plotDefinition.setName("plot");
		schema.addRootEntityDefinition(plotDefinition);
		EntityDefinition cambios = schema.createEntityDefinition();
		cambios.setName("cambios");
		cambios.setMultiple(true);
		cambios.setEnumerate(true);
		plotDefinition.addChildDefinition(cambios);
		CodeAttributeDefinition code = schema.createCodeAttributeDefinition();
		code.setName("code");
		code.setKey(true);
		code.setList(kinds);
		cambios.addChildDefinition(code);
		TextAttributeDefinition note = schema.createTextAttributeDefinition();
		note.setName("imagen");
		cambios.addChildDefinition(note);

		CollectRecord record = new CollectRecord(survey, null, "plot");
		RecordUpdater updater = new RecordUpdater();
		updater.initializeNewRecord(record);
		plot = record.getRootEntity();
		// The record as saved before item 1 was in the list: only the row of item 2
		for (Entity row : plot.findChildEntitiesByKeys("cambios", "1")) {
			updater.deleteNode(row);
		}
		assertTrue(plot.findChildEntitiesByKeys("cambios", "1").isEmpty());
	}

	@Test
	void readTheMissingRowIsEmptyAndSavedItIsAddedWithTheItemsCode() {
		// Read (the form opened): no row, no error
		assertNull(handler.getChildEntity("entity_cambios[1].text_imagen", plot));

		Map<String, String> parameters = new LinkedHashMap<>();
		parameters.put("collect_entity_cambios[1].text_imagen", "2019");
		Map<String, String> invalid = new LinkedHashMap<>();
		balloonInputFieldsUtils.saveToEntity(parameters, plot, false, invalid);
		assertTrue(invalid.isEmpty(), invalid.toString());

		List<Entity> rows = plot.findChildEntitiesByKeys("cambios", "1");
		assertEquals(1, rows.size());
		assertEquals("2019", ((TextAttribute) rows.get(0).getChild("imagen")).getText());
		// The row of item 2 is untouched, and saving again finds the new row
		assertEquals(1, plot.findChildEntitiesByKeys("cambios", "2").size());
		balloonInputFieldsUtils.saveToEntity(parameters, plot, false, invalid);
		assertEquals(2, plot.getCount("cambios"));
	}

	@Test
	void aCodeTheListDoesNotHaveIsStillAnError() {
		assertThrows(IllegalStateException.class, () -> handler.getChildEntity("entity_cambios[9].text_imagen", plot));
	}
}
