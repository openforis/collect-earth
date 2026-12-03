package org.openforis.collect.earth.app.server;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

import org.junit.jupiter.api.Test;
import org.openforis.collect.earth.app.server.AbstractPlacemarkDataController.ParametersKeyComparator;

/** The order the form's values are saved in: the TreeMap they go through must keep every one of them */
class ParametersKeyComparatorTest {

	private static final List<String> SURVEY_ORDER = Arrays.asList("a[$index].x", "m", "z[$index].x",
			"a[$index].b[$index].x");

	private static Map<String, String> sorted(String... keys) {
		Map<String, String> map = new TreeMap<>(new ParametersKeyComparator(SURVEY_ORDER));
		for (String key : keys) {
			map.put(key, key);
		}
		return map;
	}

	@Test
	void everyValueIsKeptAndFoundAgain() {
		// a[2].x < m < z[1].x by the survey, but z[1].x < a[2].x by row: a cycle, and a TreeMap missed keys
		Map<String, String> map = sorted("z[1].x", "a[2].x", "m", "a[1].b[2].x", "a[1].b[3].x");
		assertEquals(5, map.size(), "two rows of a nested table were one key");
		for (String key : map.keySet()) {
			assertEquals(key, map.get(key));
		}
	}

	@Test
	void thePlotsFieldsComeFirstThenRowByRowInTheSurveysOrder() {
		assertEquals(Arrays.asList("m", "unknown", "a[1].x", "z[1].x", "a[2].x"),
				Arrays.asList(sorted("a[2].x", "z[1].x", "unknown", "a[1].x", "m").keySet().toArray()));
	}
}
