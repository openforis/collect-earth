package org.openforis.collect.earth.app.service;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.util.Arrays;
import java.util.HashMap;
import java.util.Map;

import org.junit.jupiter.api.Test;

import com.fasterxml.jackson.databind.ObjectMapper;

public class PlotIndexNearTest {

	/** Plots on both sides of the ±180° meridian, 223 m apart, are neighbours, not 40,000 km apart */
	@Test
	public void theNeighboursAcrossTheAntimeridianAreFound() throws Exception {
		Map<String, Integer> position = new HashMap<>();
		position.put("east", 0);
		position.put("west", 1);
		PlotFileIndex.PlotIndex index = new PlotFileIndex.PlotIndex("", "", "", null, new String[] { "id" }, Arrays.asList("east", "west"),
				Arrays.asList(null, null), Arrays.asList(new double[] { 0, 179.999 }, new double[] { 0, -179.999 }),
				Arrays.asList(new String[] { "east" }, new String[] { "west" }), position, new ObjectMapper());
		assertEquals(Arrays.asList(0, 1), index.near(0, 3000, 10));
		assertEquals(Arrays.asList(1, 0), index.near(1, 3000, 10));
	}
}
