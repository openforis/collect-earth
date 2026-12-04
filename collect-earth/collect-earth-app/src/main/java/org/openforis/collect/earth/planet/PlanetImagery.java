package org.openforis.collect.earth.planet;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Arrays;
import java.util.Base64;
import java.util.Calendar;
import java.util.Date;
import java.util.HashMap;
import java.util.Map;
import java.util.TimeZone;

import org.apache.commons.lang3.ArrayUtils;
import org.apache.commons.lang3.StringUtils;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonDeserializer;

public class PlanetImagery {

	private static final Logger logger = LoggerFactory.getLogger(PlanetImagery.class);
	static final Gson gson = new GsonBuilder().setDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'")
			// Responses carry microseconds, which the lenient format above read as milliseconds (up to 16 minutes later)
			.registerTypeAdapter(Date.class, (JsonDeserializer<Date>) (json, type, ctx) -> Date.from(Instant.parse(json.getAsString())))
			.create();

	private String apiKey;

	private static final int MAX_RETRIES = 6;

	public PlanetImagery(String apiKey) {
		super();
		this.apiKey = apiKey;
	}

	private Filter<FilterConfig> getDateFilter(Date start, Date end) {
		Filter<FilterConfig> dateFilter = new Filter<>();
		dateFilter.setType(FilterType.DATERANGE);
		dateFilter.setFieldName(PlanetAttributes.ACQUIRED);
		dateFilter.setConfig(new FilterConfig(new DatePlanet(start), new DatePlanet(end)));
		return dateFilter;
	}

	private Filter<FilterConfig> getGeometryFilter(GeoJson geoJson) {
		Filter<FilterConfig> geoFilter = new Filter<>();
		geoFilter.setType(FilterType.GEOMETRY);
		geoFilter.setFieldName(PlanetAttributes.GEOMETRY);
		geoFilter.setConfig(new FilterConfig(geoJson.getType(), geoJson.getCoordinates()));
		return geoFilter;
	}

	private Filter<Filter[]> getAndFilter(Filter[] filters) {
		Filter<Filter[]> andFilter = new Filter<>();
		andFilter.setType(FilterType.AND);
		andFilter.setConfig(filters);
		return andFilter;
	}

	private Filter<Filter[]> getOrFilter(Filter[] filters) {
		Filter<Filter[]> andFilter = new Filter<>();
		andFilter.setType(FilterType.OR);
		andFilter.setConfig(filters);
		return andFilter;
	}

	private Filter<String[]> getStringInFilter(String fieldName, String[] strings) {
		Filter<String[]> stringInFilter = new Filter<>();
		stringInFilter.setType(FilterType.STRING_IN);
		stringInFilter.setFieldName(fieldName);
		stringInFilter.setConfig(strings);
		return stringInFilter;
	}

	private String sendRequest(URL url, Object jsonObject) throws IOException {
		for (int attempt = 0; ; attempt++) {
			HttpURLConnection conn = getAuthenticatedConnection(url, jsonObject);
			try {
				buildRequet(jsonObject, conn);
				// Too many consecutive requests: wait a bit and try again
				if (conn.getResponseCode() == 429 && attempt < MAX_RETRIES) {
					Thread.sleep(5000);
					continue;
				}
				return readStream(conn.getInputStream()).toString();
			} catch (InterruptedException e) {
				Thread.currentThread().interrupt();
				throw new IOException("Interrupted while waiting to retry the Planet request", e);
			} finally {
				conn.disconnect();
			}
		}
	}

	private void buildRequet(Object jsonObject, HttpURLConnection conn)
			throws IOException {
		byte[] postDataBytes = null;
		if (jsonObject != null) {
			String jsonInputString = gson.toJson(jsonObject);
			postDataBytes = jsonInputString.getBytes( StandardCharsets.UTF_8.name());
			logger.info(jsonInputString);
		}
		if (postDataBytes != null) {
			conn.setRequestProperty("Content-Length", String.valueOf(postDataBytes.length));
			conn.getOutputStream().write(postDataBytes);
		} else {
			conn.setRequestProperty("Content-Length", "0");
		}
	}

	private HttpURLConnection getAuthenticatedConnection(URL url, Object jsonObject)
			throws IOException {
		checkKeyDestination(url);
		HttpURLConnection conn = (HttpURLConnection) url.openConnection();

		// very  important to keep the semicolon at the end
		String basicAuth = "Basic " + new String(Base64.getEncoder().encode((apiKey + ":").getBytes()));
		conn.setRequestProperty("Authorization", basicAuth);
		
		//conn.setRequestProperty("Authorization", "api-key " + apiKey);

		conn.setRequestMethod(jsonObject != null ? "POST" : "GET");
		conn.setConnectTimeout(15000);
		conn.setReadTimeout(30000);
		conn.setRequestProperty("Content-Type", "application/json");
		conn.setRequestProperty("Accept", "application/json");
		conn.setDoOutput(true);
		return conn;
	}

	/** The API key goes only to Planet over HTTPS: the URLs of the next pages come from the response. */
	static void checkKeyDestination(URL url) throws IOException {
		if (!"https".equals(url.getProtocol()) || !url.getHost().toLowerCase().endsWith(".planet.com")) {
			throw new IOException("Refusing to send the Planet API key to " + url);
		}
	}

	private StringBuilder readStream(InputStream is) throws IOException {
		StringBuilder response = new StringBuilder();
		try (BufferedReader br = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) {
			String responseLine = null;
			while ((responseLine = br.readLine()) != null) {
				response.append(responseLine.trim());
			}
		}
		return response;
	}

	private Feature[] search(String[] itemTypes, Filter[] filters, Integer maxResults) throws IOException {

		Filter<Filter[]> andFilter = getAndFilter(filters);
		SearchRequest searchRequest = new SearchRequest(itemTypes, andFilter);

		String response = sendRequest(new URL("https://api.planet.com/data/v1/quick-search"), searchRequest);
		Feature[] featuresInPage = getNextPage(response);

		if (featuresInPage != null && maxResults != null ) {
			Arrays.sort(featuresInPage, new FeatureSorter());

			if (featuresInPage.length > maxResults) {
				featuresInPage = ArrayUtils.subarray(featuresInPage, 0, maxResults);
			}
			ArrayUtils.reverse(featuresInPage);
		}

		return featuresInPage;

	}

	private Feature[] getNextPage(String resJson) throws IOException {
		if (StringUtils.isNotBlank(resJson)) {
			Response resp = gson.fromJson(resJson, Response.class);
			Feature[] features = resp.getFeatures();
			Links links = resp.getLinks();
			if (links != null && links.getNext() != null) {
				String nextUrl = links.getNext();
				String res = sendRequest(new URL(nextUrl), null);
				Feature[] nextFeatures = getNextPage(res);
				return ArrayUtils.addAll(features, nextFeatures);
			} else {
				return features;
			}
		} else {
			return new Feature[] {};
		}
	}

	private String getLayers(Feature[] features) throws IOException {
		String layerUrl = "";
		if (features.length > 0) {
			String[] ids = new String[features.length];
			for (int i = 0; i < ids.length; i++) {
				Feature feature = features[i];

				String idSearch = feature.getProperties().getItemType() + ':' + feature.getId();
				ids[i] = idSearch;
			}

			SearchRequest layerRequest = new SearchRequest(ids);
			String layers = sendRequest(new URL("https://tiles0.planet.com/data/v1/layers"), layerRequest);
			LayerResponse layerResponse = gson.fromJson(layers, LayerResponse.class);
			if (layerResponse != null && ArrayUtils.isNotEmpty(layerResponse.getTiles())) {
				layerUrl = layerResponse.getTiles()[0];
			}
		}
		return layerUrl;
	}

	private Feature[] getFeatures (PlanetRequestParameters planetRequestParameters ) throws IOException {
		Calendar thresholdQuality = Calendar.getInstance();
		thresholdQuality.clear(); // else the threshold keeps the current time of day
		thresholdQuality.set(2016, 0,1);

		GeoJson geometry = new GeoJson("Polygon", planetRequestParameters.getCoords());
		Filter<?> geometryFilter = getGeometryFilter(geometry);
		Filter<?>[] filters = null;
		/* maybe we can use test quality anyway
		 * it gets complicated when the filter start/end date is multiyear
		 */
		if( planetRequestParameters.getStart().before( thresholdQuality.getTime() ) && planetRequestParameters.getEnd().after( thresholdQuality.getTime() ) ) {

			Filter<?> qualityFilter = getStringInFilter("quality_category", new String[] { "standard" });
			Filter<?> before2016Filter = getDateFilter(planetRequestParameters.getStart(), thresholdQuality.getTime() );
			Filter<?> after2016Filter = getDateFilter(thresholdQuality.getTime(), planetRequestParameters.getEnd() );

			Filter<Filter[]> after2016AndStandardQuality = getAndFilter( new Filter[] { after2016Filter, qualityFilter } );
			Filter<Filter[]> before2016OrAfter2016AndStandardQuality = getOrFilter( new Filter[] { before2016Filter, after2016AndStandardQuality } );

			// Add quality filter only for images after 2016

			filters = new Filter[] { before2016OrAfter2016AndStandardQuality, geometryFilter };

		}else if( planetRequestParameters.getStart().after( thresholdQuality.getTime() ) ) {
			Filter<?> dateFilter = getDateFilter(planetRequestParameters.getStart(), planetRequestParameters.getEnd());
			// Add quality filter only for images after 2016
			Filter<?> qualityFilter = getStringInFilter("quality_category", new String[] { "standard" });
			filters = new Filter[] { dateFilter, geometryFilter, qualityFilter };
		}else {
			Filter<?> dateFilter = getDateFilter(planetRequestParameters.getStart(), planetRequestParameters.getEnd());
			filters = new Filter[] { dateFilter, geometryFilter };
		}

		return search(planetRequestParameters.getItemTypes(), filters, null);
	}

	public String getLayerUrl(PlanetRequestParameters planetRequestParameters) throws IOException {
		Feature[] searchResults = getFeatures (planetRequestParameters);
		return searchResults!=null ? getLayers(searchResults) : null;
	}

	public Map<String, String> getAvailableDates(PlanetRequestParameters planetRequestParameters) throws IOException {

		Feature[] searchResults = getFeatures (planetRequestParameters);

		Map<String, String> datesAvailable = new HashMap<>();

		Calendar cal = Calendar.getInstance(TimeZone.getTimeZone("UTC")); // acquired is a UTC time
		if( searchResults != null ) {
			for (Feature feature : searchResults) {
				cal.setTime( feature.getProperties().acquired );
				int year = cal.get( Calendar.YEAR );
				int month = cal.get( Calendar.MONTH ) + 1;
				int day = cal.get( Calendar.DATE );
				datesAvailable.put( year+""+ ( month<10?"0"+month:month ), "true"); // THe month, in order to know for whcioh moinths there are images
				datesAvailable.put( year+""+ ( month<10?"0"+month:month )+ ( day<10?"0"+day:day ), "true");
			}
		}
		return datesAvailable;
	}
}
