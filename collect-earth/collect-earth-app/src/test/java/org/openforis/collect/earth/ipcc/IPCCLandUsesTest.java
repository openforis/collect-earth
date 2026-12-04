package org.openforis.collect.earth.ipcc;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.util.Collections;

import org.junit.jupiter.api.Test;
import org.openforis.collect.earth.app.service.EarthSurveyService;
import org.openforis.collect.model.CollectSurvey;
import org.openforis.idm.metamodel.CodeList;
import org.openforis.idm.metamodel.CodeListLevel;
import org.springframework.test.util.ReflectionTestUtils;

/** The land uses of one survey are not kept for the next one: the singleton lives as long as Collect Earth. */
class IPCCLandUsesTest {

	private final EarthSurveyService surveys = mock(EarthSurveyService.class);
	private final IPCCLandUses landUses = new IPCCLandUses();

	@Test
	void aSurveyWithoutLandUsesIsRefusedAfterOneWithThem() {
		ReflectionTestUtils.setField(landUses, "earthSurveyService", surveys);
		CollectSurvey withLandUses = mock(CollectSurvey.class);
		CodeList landUse = codeList("category");
		CodeList subcategory = codeList("subcategory");
		when(withLandUses.getCodeList("land_use")).thenReturn(landUse);
		when(withLandUses.getCodeList("land_use_subcategory")).thenReturn(subcategory);
		when(surveys.getCollectSurvey()).thenReturn(withLandUses);
		landUses.initializeCodeListValues();
		assertEquals("land_use", landUses.CODE_LIST_LAND_USE);

		when(surveys.getCollectSurvey()).thenReturn(mock(CollectSurvey.class));
		assertThrows(IllegalArgumentException.class, landUses::initializeCodeListValues);
	}

	private static CodeList codeList(String levelName) {
		CodeList list = mock(CodeList.class);
		CodeListLevel level = mock(CodeListLevel.class);
		when(level.getName()).thenReturn(levelName);
		when(list.getHierarchy()).thenReturn(Collections.singletonList(level));
		return list;
	}
}
