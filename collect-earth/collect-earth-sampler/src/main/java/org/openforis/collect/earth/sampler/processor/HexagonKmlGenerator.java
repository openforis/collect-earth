package org.openforis.collect.earth.sampler.processor;

import org.openforis.collect.earth.app.EarthConstants.BUFFER_SHAPE;

public class HexagonKmlGenerator extends CircleKmlGenerator{

	private static final int NUMBER_OF_VERTICES_IN_HEXAGON = 6;

	public HexagonKmlGenerator(String epsgCode, String hostAddress,
			String localPort, Integer innerPointSide, Integer numberOfPoints,
			double radius, String distanceToBuffers, BUFFER_SHAPE bufferShape) {
		super(epsgCode, hostAddress, localPort, innerPointSide, numberOfPoints, radius, distanceToBuffers, bufferShape);

	}

	/** Inside the hexagon of the radius, vertices east and west: the circle's points beyond its flat north and south edges were outside the plot */
	@Override
	protected boolean isInsidePlot(double offsetLong, double offsetLat) {
		final double x = Math.abs(offsetLong);
		final double y = Math.abs(offsetLat);
		final double r = getRadiusOfCircle();
		return y <= r * Math.sqrt(3) / 2 && y <= Math.sqrt(3) * (r - x);
	}

	@Override
	protected int getNumberOfExternalPoints() {
		return NUMBER_OF_VERTICES_IN_HEXAGON;
	}
}
