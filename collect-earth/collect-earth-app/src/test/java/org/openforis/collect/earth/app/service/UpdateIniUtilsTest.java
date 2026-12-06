package org.openforis.collect.earth.app.service;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;

public class UpdateIniUtilsTest {

	private final UpdateIniUtils ini = new UpdateIniUtils();

	@Test
	public void anIgnoredUpdateIsNotOfferedAgainEvenAMonthBehind() {
		String online = "202612011200";
		String twoMonthsBefore = "202610011200";
		assertTrue(ini.shouldWarn(online, twoMonthsBefore, "", false));
		assertFalse(ini.shouldWarn(online, twoMonthsBefore, online, false));
		assertFalse(ini.shouldWarn(online, twoMonthsBefore, online, true));
		// A later build than the one ignored is offered again
		assertTrue(ini.shouldWarn(online, twoMonthsBefore, "202611011200", false));
		// A minor one less than a month newer is not offered
		assertFalse(ini.shouldWarn(online, "202611251200", "", false));
		assertTrue(ini.shouldWarn(online, "202611251200", "", true));
	}
}
