package org.openforis.collect.earth.app.service;

import java.io.File;
import java.io.IOException;
import java.net.MalformedURLException;
import java.net.URL;
import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Date;
import java.util.HashMap;
import java.util.Map;

import org.openforis.collect.earth.sampler.model.SimplePlacemarkObject;
import org.openforis.collect.earth.sampler.utils.FreemarkerTemplateUtils;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import freemarker.template.TemplateException;

/**
 * Customizes a ancillary Map page to open zoomed into a coordinate. The HTML page is
 * created in a temporary file and its URL is returned so that it can be opened
 * in a browser. A freemarker template that contains the javascript code to
 * customize the ancillary Map is used and the parameters for the specific
 * coordinates are applied to it. This service uses the same code than the KML
 * generator to get the plot sample deign as chosen through the configuration by
 * the user.
 *
 * @author Alfonso Sanchez-Paus Diaz
 *
 */
@Component
public class GeolocalizeMapService {

	private static final String RESOURCES_FOLDER = "resources";

	/**
	 * The file that contains the freemarker template used to produce the ancillary Maps
	 * code.
	 */

	public static final String FREEMARKER_PLANET_DAILY_HTML_TEMPLATE = RESOURCES_FOLDER + File.separator + "collectPlanetHtml.fmt";


	public static final String FREEMARKER_STREET_VIEW_HTML_TEMPLATE = RESOURCES_FOLDER + File.separator
			+ "collectStreetView.fmt";
	@Autowired
	LocalPropertiesService localPropertiesService;

	private final Logger logger = LoggerFactory.getLogger(this.getClass());
	/** The last page made from each template, deleted when the page of a later plot selection is made */
	private final Map<String, Page> lastPages = new java.util.concurrent.ConcurrentHashMap<>();

	private record Page(long selection, File file) {
	}

	@Autowired
	KmlGeneratorService kmlGeneratorService;

	public void addDatesForImages(final Map<String, Object> data) {
		SimpleDateFormat dt1 = new SimpleDateFormat("yyyy-MM-dd");
		Date todayDate = new Date();
		String dateAsExpected = dt1.format(todayDate);
		data.put("todayDate", dateAsExpected);

		Calendar cal = Calendar.getInstance();
		cal.setTime(todayDate);
		cal.add(Calendar.YEAR, -1);

		data.put("oneYearAgoDate", dt1.format(cal.getTime()));

	}

	private File applyData(Map<String, Object> data, String freemarkerTemplateFile, long selection)
			throws IOException, TemplateException {

		final File templateFileSrc = new File(freemarkerTemplateFile);

		final File tempFileDst = File.createTempFile("selenium", ".html");
		tempFileDst.deleteOnExit();
		// One file per template: each holds a key and a plot, and a killed Collect Earth would leave one per plot
		lastPages.compute(freemarkerTemplateFile, (template, last) -> {
			if (last != null && last.selection() > selection) {
				// shortcut: an older plot's late page stays until exit (deleteOnExit); deleting the newer one broke its tab
				return last;
			}
			if (last != null && !last.file().delete()) {
				logger.debug("Could not delete {}", last.file());
			}
			return new Page(selection, tempFileDst);
		});

		FreemarkerTemplateUtils.applyTemplate(templateFileSrc, tempFileDst, data);

		return tempFileDst;

	}

	public Map<String, Object> getPlacemarkData(SimplePlacemarkObject placemarkObject) {
		final Map<String, Object> data = new HashMap<>();
		data.put("placemark", placemarkObject);
		return data;
	}

	/**
	 * Produces a URL using Planet Labs explorer expected format
	 *
	 * @param placemarkObject
	 *            The data of the plot.
	 * @param freemarkerTemplate
	 *            The freemarker template file to use
	 * @param selection
	 *            the number of the plot selection: the page of an earlier one is deleted, never of a later one
	 * @param extraData
	 * 				Variable listof key value strings
	 * @return The URL to the temporary file that can be used to load it in a
	 *         browser.
	 */
	public URL getUrlToFreemarkerOutput(SimplePlacemarkObject placemarkObject, String freemarkerTemplate, long selection,
			String... extraData) {

		final Map<String, Object> data = getPlacemarkData(placemarkObject);

		if( extraData !=null) {
			for (int i = 0; i < extraData.length; i = i+2) {
				data.put(extraData[i], extraData[i+1]);
			}
		}
		return processTemplateWithData(freemarkerTemplate, data, selection);

	}


	private URL processTemplateWithData(String freemarkerTemplate, final Map<String, Object> data, long selection) {
		File transformedHtml = null;
		try {
			transformedHtml = applyData(data, freemarkerTemplate, selection);
		} catch (final Exception e) {
			// Not the data: it holds the Planet or Google Maps key and the plot
			logger.error("Exception when applying template " + freemarkerTemplate, e);
		}
		if (transformedHtml != null) {
			try {
				return transformedHtml.toURI().toURL();
			} catch (MalformedURLException e) {
				logger.error("Error generating URL for File " + transformedHtml.getAbsolutePath());
				return null;
			}
		} else {
			logger.error("No ancillary map HTML generated.");
			return null;
		}
	}
}
