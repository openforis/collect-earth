package org.openforis.collect.earth.sampler.processor;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.List;

import org.junit.jupiter.api.Test;
import org.locationtech.jts.geom.Coordinate;
import org.openforis.collect.earth.app.EarthConstants.BUFFER_SHAPE;
import org.openforis.collect.earth.sampler.model.SimpleCoordinate;
import org.openforis.collect.earth.sampler.model.SimplePlacemarkObject;
import org.openforis.collect.earth.sampler.model.SimpleRegion;
import org.openforis.collect.earth.sampler.utils.CoordinateUtils;

/** The geometry of the plot shapes the review found wrong. */
public class PlotShapesTest {

	private static final double[] CENTRE = { 10, 20 };

	private static SimplePlacemarkObject plot() {
		return new SimplePlacemarkObject(CENTRE, "1");
	}

	@Test
	public void eachPointOfASquareWithCirclesIsItsOwnClosedRing() throws Exception {
		SimplePlacemarkObject plot = plot();
		new SquareWithCirclesKmlGenerator("EPSG:4326", "localhost", "8028", 2, 9, 10, 0, "", BUFFER_SHAPE.NONE).fillSamplePoints(plot);
		assertEquals(9, plot.getPoints().size());
		for (SimplePlacemarkObject point : plot.getPoints()) {
			List<SimpleCoordinate> ring = point.getShape();
			assertEquals(5, ring.size());
			assertEquals(ring.get(0), ring.get(4));
		}
	}

	@Test
	public void theRegionOfACircleHasItsLatitudesNorthAndSouth() throws Exception {
		SimplePlacemarkObject plot = plot();
		new CircleKmlGenerator("EPSG:4326", "localhost", "8028", 2, 1, 50, "", BUFFER_SHAPE.NONE).fillExternalLine(plot);
		SimpleRegion region = plot.getRegion();
		assertTrue(Double.parseDouble(region.getNorth()) > 10 && Double.parseDouble(region.getSouth()) < 10);
		assertTrue(Double.parseDouble(region.getEast()) > 20 && Double.parseDouble(region.getWest()) < 20);
	}

	@Test
	public void theRegionOfAnNfmaTractBoundsItsPolygonsAndItsLinesAreTwoPoints() throws Exception {
		SimplePlacemarkObject plot = plot();
		new NfmaKmlGenerator("EPSG:4326", "localhost", "8028", 250, true).fillExternalLine(plot);
		SimpleRegion region = plot.getRegion();
		for (List<SimpleCoordinate> ring : plot.getMultiShape()) {
			for (SimpleCoordinate vertex : ring) {
				double[] latLong = vertex.getCoordinates();
				assertTrue(latLong[0] <= Double.parseDouble(region.getNorth()) && latLong[0] >= Double.parseDouble(region.getSouth()));
				assertTrue(latLong[1] <= Double.parseDouble(region.getEast()) && latLong[1] >= Double.parseDouble(region.getWest()));
			}
		}
		String kml = plot.getKmlPolygon();
		String line = kml.substring(kml.indexOf("<LineString><coordinates>") + 25, kml.indexOf("</coordinates></LineString>"));
		assertEquals(2, line.trim().split("\\s+").length, line);
	}

	@Test
	public void theRandomPointsOfAHexagonAreInsideIt() throws Exception {
		HexagonKmlGenerator hexagon = new HexagonKmlGenerator("EPSG:4326", "localhost", "8028", 2, 2, 100, "", BUFFER_SHAPE.NONE);
		// The hexagon of radius 100 with vertices east and west: within the apothem of its three pairs of edges
		double apothem = 100 * Math.sqrt(3) / 2;
		for (int x = -100; x <= 100; x += 2) {
			for (int y = -100; y <= 100; y += 2) {
				boolean inside = Math.abs(y) <= apothem && Math.abs(x * Math.sqrt(3) / 2 + y / 2d) <= apothem
						&& Math.abs(x * Math.sqrt(3) / 2 - y / 2d) <= apothem;
				assertEquals(inside, hexagon.isInsidePlot(x, y), x + "," + y);
			}
		}
	}

	@Test
	public void theOffsetOfACoordinateKeepsXAsTheLongitude() throws Exception {
		Coordinate moved = CoordinateUtils.getPointWithOffset(new Coordinate(20, 10), 0, 1000);
		assertEquals(20, moved.x, 1e-9);
		assertTrue(moved.y > 10);
	}

	@Test
	public void aPolygonWithAHoleIsDrawnByItsOuterRingOnly() {
		List<List<SimpleCoordinate>> rings = new PolygonWktGenerator("EPSG:4326", "localhost", "8028").getPolygonsInMultiGeometry(
				"MULTIPOLYGON (((0 0, 10 0, 10 10, 0 10, 0 0), (4 4, 6 4, 6 6, 4 6, 4 4)), ((20 20, 21 20, 21 21, 20 20)))");
		assertEquals(2, rings.size());
		assertEquals(5, rings.get(0).size());
		assertEquals(4, rings.get(1).size());
	}
}
