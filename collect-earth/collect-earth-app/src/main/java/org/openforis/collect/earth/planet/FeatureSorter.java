package org.openforis.collect.earth.planet;

import java.util.Comparator;

/** The least cloudy first, then the most confident; what has no cloud data goes last. */
public class FeatureSorter implements Comparator<Feature>{

	private static final Comparator<Feature> ORDER = Comparator
			.comparing((Feature f) -> f.getProperties().getCloudPercent(), Comparator.nullsLast(Comparator.<Integer>naturalOrder()))
			.thenComparing(f -> f.getProperties().getVisibleConfidencePercent(), Comparator.nullsLast(Comparator.<Integer>reverseOrder()))
			.thenComparing(f -> f.getProperties().getCloudCover(), Comparator.nullsLast(Comparator.<Float>naturalOrder()));

	@Override
	public int compare(Feature o1, Feature o2) {
		return ORDER.compare(o1, o2);
	}

}
