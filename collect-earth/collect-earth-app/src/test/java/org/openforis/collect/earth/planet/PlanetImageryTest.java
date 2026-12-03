package org.openforis.collect.earth.planet;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.io.IOException;
import java.net.URL;
import java.text.SimpleDateFormat;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

import org.junit.jupiter.api.Test;

class PlanetImageryTest {

	@Test
	void theApiKeyGoesOnlyToPlanetOverHttps() throws Exception {
		assertDoesNotThrow(() -> PlanetImagery.checkKeyDestination(new URL("https://api.planet.com/data/v1/quick-search")));
		assertDoesNotThrow(() -> PlanetImagery.checkKeyDestination(new URL("https://tiles0.planet.com/data/v1/layers")));
		for (String url : new String[] { "http://api.planet.com/data/v1/searches", "https://attacker.example/next",
				"https://api.planet.com.attacker.example/next", "https://notplanet.com/next" }) {
			assertThrows(IOException.class, () -> PlanetImagery.checkKeyDestination(new URL(url)), url);
		}
	}

	@Test
	void microsecondsAreNotReadAsMilliseconds() {
		FeatureProperties properties = PlanetImagery.gson.fromJson("{\"acquired\":\"2022-03-05T23:50:10.746422Z\"}",
				FeatureProperties.class);
		assertEquals(Instant.parse("2022-03-05T23:50:10.746Z"), properties.getAcquired().toInstant());
	}

	@Test
	void theDatesOfTheRequestAreWrittenAsBefore() throws Exception {
		SimpleDateFormat format = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'");
		DatePlanet start = new DatePlanet(new SimpleDateFormat("yyyy-MM-dd").parse("2022-03-05"));
		String json = PlanetImagery.gson.toJson(new FilterConfig(start, start));
		assertEquals("{\"gte\":\"" + format.format(start) + "\",\"lt\":\"" + format.format(start) + "\"}", json);
		assertEquals(format.format(start), start.toString());
	}

	@Test
	void theSorterKeepsTheComparatorContract() {
		List<Feature> features = new ArrayList<>();
		Integer[] percents = { null, 0, 10, 10 };
		Float[] covers = { null, 0.1f, 0.5f };
		for (Integer cloud : percents) {
			for (Integer confidence : percents) {
				for (Float cover : covers) {
					FeatureProperties properties = new FeatureProperties();
					properties.cloud_percent = cloud;
					properties.visible_confidence_percent = confidence;
					properties.cloud_cover = cover;
					Feature feature = new Feature();
					feature.setProperties(properties);
					features.add(feature);
				}
			}
		}
		FeatureSorter sorter = new FeatureSorter();
		for (Feature a : features) {
			for (Feature b : features) {
				assertEquals(Integer.signum(sorter.compare(a, b)), -Integer.signum(sorter.compare(b, a)));
			}
		}
		features.sort(sorter);
		assertEquals(Integer.valueOf(0), features.get(0).getProperties().getCloudPercent(), "the least cloudy first");
		assertEquals(null, features.get(features.size() - 1).getProperties().getCloudPercent(), "no cloud data last");
	}
}
