package org.openforis.collect.earth.app.server.api;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.util.Map;

import org.junit.jupiter.api.Test;

/** Whose a plot is on this computer: the form asks before a change makes another person's plot theirs */
public class PlotOwnerControllerTest {

	@Test
	public void aPlotIsAnotherPersonsOnlyUnderAnotherName() {
		assertEquals(Map.of("operator", "ana", "mine", false), PlotOwnerController.owner("ana", "bob"));
		assertEquals(Map.of("operator", "ana", "mine", true), PlotOwnerController.owner(" ana ", "Ana"));
		// No name (no record yet, or saved before names): nobody's
		assertEquals(Map.of("operator", "", "mine", true), PlotOwnerController.owner(null, "bob"));
		assertEquals(Map.of("operator", "", "mine", true), PlotOwnerController.owner("", "bob"));
	}
}
