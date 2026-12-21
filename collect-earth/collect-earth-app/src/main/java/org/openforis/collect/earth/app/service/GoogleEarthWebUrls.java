package org.openforis.collect.earth.app.service;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.openforis.collect.earth.sampler.model.SimpleCoordinate;
import org.openforis.collect.earth.sampler.model.SimplePlacemarkObject;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * Google Earth Web keeps its camera in the page URL:
 * {@code https://earth.google.com/web/@LAT,LON,ALTa,DISTd,FOVy,HEADINGh,TILTt,ROLLr}. It has
 * no public API, so Collect Earth both drives it and reads its position through this URL.
 */
public final class GoogleEarthWebUrls {

	public static final String BASE = "https://earth.google.com/web";

	/** Camera distance (metres) for a plot whose size is not known. A plot of known size gets {@link #plotDistance(double, double)}. */
	public static final int PLOT_DISTANCE = 400;
	/**
	 * Share of the view height the plot fills: 400 m showed a plot of 30 m on 12% of it (80 to 155 pixels), too small to
	 * interpret. Close to 40%, the plot is large and its surroundings are still in view, on the sides even more.
	 */
	public static final double PLOT_VIEW_SHARE = 0.375;
	/** Nearer, a very small plot (a point, a few metres) would show the imagery blurred, and the camera hits buildings. */
	static final int MIN_PLOT_DISTANCE = 60;
	/** Farther, a very large plot (a polygon of square kilometres) would be flown to from almost the overview. */
	static final int MAX_PLOT_DISTANCE = 4000;
	private static final double METRES_PER_DEGREE = 111320;
	/** Camera distance (metres) for the overview shown before any plot is selected. */
	public static final int OVERVIEW_DISTANCE = 5000;

	/** Camera within this many degrees (~100 m) of the plot centre counts as "at the plot". */
	private static final double TOLERANCE_DEGREES = 0.001;

	private static final Pattern CAMERA = Pattern.compile("/web/@(-?[0-9.]+),(-?[0-9.]+),");
	private static final Pattern FULL_CAMERA = Pattern.compile(
			"/web/@(-?[0-9.]+),(-?[0-9.]+),(-?[0-9.]+)a,(-?[0-9.]+)d,(-?[0-9.]+)y,(-?[0-9.]+)h,(-?[0-9.]+)t");

	/** Beyond this tilt the view is not top-down and its ground footprint is not a rectangle. */
	private static final double MAX_TOP_DOWN_TILT = 5;
	/**
	 * Vertical field of view (degrees) of the camera URLs built by Collect Earth: Google Earth Web's own default, the
	 * "35y" of the URLs it writes itself, which it keeps unless the URL asks for another.
	 */
	private static final String DEFAULT_FOV = "35";

	/** Web Mercator's metres per pixel at zoom 0 on the equator (256-pixel tiles). */
	private static final double MERCATOR_METRES_PER_PIXEL = 156543.03392804097;
	/** The height (pixels) of a map whose window is not known yet. */
	static final double DEFAULT_MAP_HEIGHT_PIXELS = 800;
	static final int MAX_MAP_ZOOM = 23;

	private static final Logger logger = LoggerFactory.getLogger(GoogleEarthWebUrls.class);

	private GoogleEarthWebUrls() {
	}

	/**
	 * The height of ground (metres) a top-down camera {@code distance} metres above it shows from the top to the bottom
	 * of the window, with a vertical field of view of {@link #DEFAULT_FOV}.
	 */
	public static double viewHeightMeters(double distance) {
		return 2 * distance * Math.tan(Math.toRadians(Double.parseDouble(DEFAULT_FOV)) / 2);
	}

	/**
	 * The share of the view a plot fills, as set in earth.properties ({@code gew_plot_view_share}): {@link #PLOT_VIEW_SHARE}
	 * when it is not set or not a number.
	 */
	public static double plotViewShare(String setShare) {
		if (setShare == null || setShare.trim().isEmpty()) {
			return PLOT_VIEW_SHARE;
		}
		try {
			return Double.parseDouble(setShare.trim());
		} catch (NumberFormatException e) {
			logger.warn("Google Earth Web: {} is not a share of the view for gew_plot_view_share", setShare);
			return PLOT_VIEW_SHARE;
		}
	}

	/**
	 * The camera distance of the plot in Google Earth Web: see {@link #plotDistance(double, double)}, from its outline
	 * (which the KML generator fills before the plot is shown) and the share set ({@link #plotViewShare}).
	 */
	public static int plotDistance(SimplePlacemarkObject plot, String setShare) {
		return plotDistance(extentMeters(plot.getMultiShape()), plotViewShare(setShare));
	}

	/**
	 * The height of ground (metres) Google Earth Web shows the plot in, from the top to the bottom of its window: the
	 * other sources show the plot at this scale too (ESRI Wayback), so that they show the same ground.
	 */
	public static double plotViewHeightMeters(SimplePlacemarkObject plot, String setShare) {
		return viewHeightMeters(plotDistance(plot, setShare));
	}

	/**
	 * The Web Mercator zoom level that shows {@code viewHeightMeters} of ground over {@code mapHeightPixels} at the
	 * latitude: {@link #MERCATOR_METRES_PER_PIXEL} at zoom 0 on the equator, cos(latitude) times that on the ground
	 * elsewhere, half as many at each level. Rounded to a whole level, within 0 and {@link #MAX_MAP_ZOOM}.
	 */
	public static int mapZoom(double latitude, double viewHeightMeters, double mapHeightPixels) {
		double zoom = Math.log(MERCATOR_METRES_PER_PIXEL * Math.cos(Math.toRadians(latitude)) * mapHeightPixels
				/ viewHeightMeters) / Math.log(2);
		if (Double.isNaN(zoom)) {
			return MAX_MAP_ZOOM;
		}
		return (int) Math.max(0, Math.min(MAX_MAP_ZOOM, Math.round(zoom)));
	}

	/**
	 * The camera distance (metres) at which a top-down view of a plot {@code plotExtentMeters} across fills
	 * {@code viewShare} of the height of the view (the narrower side of a window wider than tall, so the plot fits across
	 * it too), with Google Earth Web's vertical field of view ({@link #DEFAULT_FOV}): the view is
	 * {@code 2 * distance * tan(fov / 2)} high. Within {@link #MIN_PLOT_DISTANCE} and {@link #MAX_PLOT_DISTANCE};
	 * {@link #PLOT_DISTANCE} for a plot of no known size. A share outside (0.05, 1] is taken as {@link #PLOT_VIEW_SHARE}.
	 */
	public static int plotDistance(double plotExtentMeters, double viewShare) {
		if (!(plotExtentMeters > 0) || Double.isInfinite(plotExtentMeters)) {
			return PLOT_DISTANCE;
		}
		double share = viewShare > 0.05 && viewShare <= 1 ? viewShare : PLOT_VIEW_SHARE;
		double viewHeight = plotExtentMeters / share;
		double distance = viewHeight / (2 * Math.tan(Math.toRadians(Double.parseDouble(DEFAULT_FOV)) / 2));
		return (int) Math.round(Math.max(MIN_PLOT_DISTANCE, Math.min(MAX_PLOT_DISTANCE, distance)));
	}

	/**
	 * The size (metres) of a plot from the outline(s) the KML generator gives it: the larger of its north-south and its
	 * east-west extents, on the ground near it (degrees of longitude shrink with the latitude). A plot across the
	 * antimeridian (179.99 and -179.99) is as wide as the shorter way round. 0 when there is no outline or an unreadable
	 * one.
	 */
	public static double extentMeters(List<List<SimpleCoordinate>> shapes) {
		double minLatitude = Double.MAX_VALUE;
		double maxLatitude = -Double.MAX_VALUE;
		double minLongitude = Double.MAX_VALUE;
		double maxLongitude = -Double.MAX_VALUE;
		int points = 0;
		if (shapes != null) {
			for (List<SimpleCoordinate> shape : shapes) {
				if (shape == null) {
					continue;
				}
				for (SimpleCoordinate coordinate : shape) {
					try {
						double latitude = Double.parseDouble(coordinate.getLatitude());
						double longitude = Double.parseDouble(coordinate.getLongitude());
						minLatitude = Math.min(minLatitude, latitude);
						maxLatitude = Math.max(maxLatitude, latitude);
						minLongitude = Math.min(minLongitude, longitude);
						maxLongitude = Math.max(maxLongitude, longitude);
						points++;
					} catch (NullPointerException | NumberFormatException e) {
						return 0;
					}
				}
			}
		}
		if (points < 2) {
			return 0;
		}
		double northSouth = (maxLatitude - minLatitude) * METRES_PER_DEGREE;
		double longitudeSpan = maxLongitude - minLongitude;
		if (longitudeSpan > 180) {
			// across the antimeridian: the span the other way round, through 180
			double minEast = Double.MAX_VALUE;
			double maxWest = -Double.MAX_VALUE;
			for (List<SimpleCoordinate> shape : shapes) {
				if (shape == null) {
					continue;
				}
				for (SimpleCoordinate coordinate : shape) {
					double longitude = Double.parseDouble(coordinate.getLongitude());
					if (longitude >= 0) {
						minEast = Math.min(minEast, longitude);
					} else {
						maxWest = Math.max(maxWest, longitude);
					}
				}
			}
			longitudeSpan = maxWest + 360 - minEast;
		}
		double eastWest = longitudeSpan * METRES_PER_DEGREE * Math.cos(Math.toRadians((minLatitude + maxLatitude) / 2));
		return Math.max(northSouth, eastWest);
	}

	/** Top-down (no heading, no tilt) view of the given point. */
	public static String cameraUrl(String latitude, String longitude, int elevation, int distance) {
		return String.format(Locale.ENGLISH, "%s/@%s,%s,%da,%dd,35y,0h,0t,0r", BASE, latitude, longitude, elevation, distance);
	}

	/** Camera latitude/longitude from a Google Earth Web URL, or null if it is not one. */
	public static double[] cameraPosition(String url) {
		if (url == null) {
			return null;
		}
		Matcher m = CAMERA.matcher(url);
		if (!m.find()) {
			return null;
		}
		try {
			return new double[] { Double.parseDouble(m.group(1)), Double.parseDouble(m.group(2)) };
		} catch (NumberFormatException e) {
			return null;
		}
	}

	/** Whether the camera in {@code url} is centred on the given point. */
	public static boolean isCameraAt(String url, double latitude, double longitude) {
		double[] camera = cameraPosition(url);
		return camera != null && Math.abs(camera[0] - latitude) < TOLERANCE_DEGREES
				&& Math.abs(wrapLongitude(camera[1] - longitude)) < TOLERANCE_DEGREES / Math.max(0.1, Math.cos(Math.toRadians(latitude)));
	}

	/** A difference of longitudes the short way round, in [-180, 180]: 180 and -180 are the same meridian. */
	static double wrapLongitude(double degrees) {
		return degrees - 360 * Math.rint(degrees / 360);
	}

	/**
	 * The camera moved over another point with {@code heightMeters} of ground in view, aimed at
	 * {@code altitude}. The heading and tilt the user gave Google Earth Web are kept: only where it
	 * looks and how far changes.
	 */
	public static String movedCameraUrl(String currentUrl, double latitude, double longitude, double heightMeters,
			double altitude) {
		Matcher m = currentUrl == null ? null : FULL_CAMERA.matcher(currentUrl);
		boolean camera = m != null && m.find();
		String fov = camera ? m.group(5) : DEFAULT_FOV;
		String heading = camera ? m.group(6) : "0";
		String tilt = camera ? m.group(7) : "0";
		double distance = heightMeters / (2 * Math.tan(Math.toRadians(Double.parseDouble(fov)) / 2));
		return String.format(Locale.ENGLISH, "%s/@%s,%s,%sa,%sd,%sy,%sh,%st,0r", BASE, number(latitude, 7),
				number(longitude, 7), number(altitude, 0), number(Math.max(1, distance), 1), fov, heading, tilt);
	}

	/** The altitude (metres) of the point the camera aims at, or null if it is not a camera URL. */
	public static Double cameraAltitude(String url) {
		Matcher m = url == null ? null : FULL_CAMERA.matcher(url);
		if (m == null || !m.find()) {
			return null;
		}
		try {
			return Double.parseDouble(m.group(3));
		} catch (NumberFormatException e) {
			return null;
		}
	}

	/** The distance (metres) of the camera from the point it aims at, or null if it is not a camera URL. */
	public static Double cameraDistance(String url) {
		Matcher m = url == null ? null : FULL_CAMERA.matcher(url);
		if (m == null || !m.find()) {
			return null;
		}
		try {
			return Double.parseDouble(m.group(4));
		} catch (NumberFormatException e) {
			return null;
		}
	}

	/**
	 * The ground area shown by a top-down Google Earth Web view: centre, size in metres
	 * (from the camera distance, the vertical field of view and the window aspect ratio) and
	 * heading in degrees clockwise from north. Null for other URLs or tilted views.
	 */
	public static Map<String, Object> cameraView(String url, double windowWidth, double windowHeight) {
		return cameraView(url, windowWidth, windowHeight, null);
	}

	/**
	 * As {@link #cameraView(String, double, double)}, for ground at {@code groundAltitude} metres (null if
	 * unknown). A camera aimed below the ground ( 0a over hills, as in the URLs built from the plot
	 * elevation ) is that much nearer to the ground than its distance says.
	 */
	public static Map<String, Object> cameraView(String url, double windowWidth, double windowHeight, Double groundAltitude) {
		Matcher m = url == null ? null : FULL_CAMERA.matcher(url);
		if (m == null || !m.find() || windowWidth <= 0 || windowHeight <= 0) {
			return null;
		}
		try {
			double distance = Double.parseDouble(m.group(4));
			double fov = Double.parseDouble(m.group(5));
			double tilt = Double.parseDouble(m.group(7));
			if (Math.abs(tilt) > MAX_TOP_DOWN_TILT) {
				return null;
			}
			if (groundAltitude != null) {
				distance = Math.max(1, distance - Math.max(0, groundAltitude - Double.parseDouble(m.group(3))));
			}
			double height = 2 * distance * Math.tan(Math.toRadians(fov) / 2);
			Map<String, Object> view = new LinkedHashMap<>();
			view.put("latitude", Double.parseDouble(m.group(1)));
			view.put("longitude", Double.parseDouble(m.group(2)));
			view.put("widthMeters", height * windowWidth / windowHeight);
			view.put("heightMeters", height);
			view.put("heading", Double.parseDouble(m.group(6)));
			return view;
		} catch (NumberFormatException e) {
			return null;
		}
	}

	public static boolean isGoogleEarthWeb(String url) {
		return url != null && url.startsWith(BASE);
	}

	/**
	 * The {@code /data=} part that opens Google Earth Web with its historical imagery shown, at the newest imagery of the
	 * place, its timeline collapsed to the date and its arrows (older, newer). Google Earth Web keeps the state of its
	 * view (historical imagery, layers...) in this part of the URL, a protocol buffer in base64, which it does not
	 * document (read from the URLs it writes, 2026-12): the historical imagery is message 5 of message 1, {1: shown,
	 * 2: the date, 3: the timeline expanded}; with no date it shows the newest. Google Earth Web writes the date there
	 * once it took it, so the URL it writes is never this one.
	 */
	static final String HISTORICAL_IMAGERY_DATA = "/data=CggqAggBQgIIAUICCAA";
	private static final Pattern DATA = Pattern.compile("/data=([A-Za-z0-9_-]+)");

	/**
	 * The camera URL a page load of Google Earth Web goes to: with the historical imagery shown, unless the page in the
	 * tab is Google Earth Web with the historical imagery hidden (the user hid it). A page load starts from the view the
	 * URL gives, so without it each load would hide the imagery the user had shown; a move in the page keeps it.
	 */
	public static String withImagery(String cameraUrl, String currentUrl) {
		if (!isGoogleEarthWeb(currentUrl) || !DATA.matcher(currentUrl).find()) {
			return cameraUrl + HISTORICAL_IMAGERY_DATA;
		}
		// A view that cannot be read (Google Earth Web changed how it writes it): loaded as it always was
		return Boolean.TRUE.equals(showsHistoricalImagery(currentUrl)) ? cameraUrl + HISTORICAL_IMAGERY_DATA : cameraUrl;
	}

	/** Whether the URL has a {@code /data=} part Google Earth Web wrote: one Collect Earth did not give it. */
	public static boolean hasPageData(String url) {
		Matcher m = url == null ? null : DATA.matcher(url);
		return m != null && m.find() && !HISTORICAL_IMAGERY_DATA.equals("/data=" + m.group(1));
	}

	/**
	 * Whether the view of a Google Earth Web URL shows the historical imagery; null when the URL has no {@code /data=}
	 * part, or one that cannot be read.
	 */
	static Boolean showsHistoricalImagery(String url) {
		Matcher m = url == null ? null : DATA.matcher(url);
		if (m == null || !m.find()) {
			return null;
		}
		try {
			byte[] view = field(java.util.Base64.getUrlDecoder().decode(m.group(1)), 1);
			if (view == null) {
				return null;
			}
			byte[] historical = field(view, 5);
			if (historical == null) {
				return false;
			}
			byte[] shown = field(historical, 1);
			return shown != null && shown.length > 0 && shown[0] != 0;
		} catch (IllegalArgumentException e) {
			return null;
		}
	}

	/**
	 * The last value of a field of a protocol buffer message: the bytes of a length-delimited one, the value of a varint
	 * one as its single byte (0 or not); null when absent.
	 *
	 * @throws IllegalArgumentException when the message cannot be read
	 */
	private static byte[] field(byte[] message, int number) {
		byte[] found = null;
		int[] at = { 0 };
		while (at[0] < message.length) {
			long key = varint(message, at);
			int type = (int) (key & 7);
			if (type == 0) {
				long value = varint(message, at);
				if (key >>> 3 == number) {
					found = new byte[] { (byte) (value == 0 ? 0 : 1) };
				}
			} else if (type == 2) {
				long length = varint(message, at);
				if (length < 0 || length > message.length - at[0]) {
					throw new IllegalArgumentException("a field longer than its message");
				}
				if (key >>> 3 == number) {
					found = java.util.Arrays.copyOfRange(message, at[0], at[0] + (int) length);
				}
				at[0] += (int) length;
			} else if (type == 1 || type == 5) {
				at[0] += type == 1 ? 8 : 4;
			} else {
				throw new IllegalArgumentException("a field of type " + type);
			}
		}
		if (at[0] > message.length) {
			throw new IllegalArgumentException("a field cut short");
		}
		return found;
	}

	private static long varint(byte[] message, int[] at) {
		long value = 0;
		for (int shift = 0; shift < 64; shift += 7) {
			if (at[0] >= message.length) {
				throw new IllegalArgumentException("a number cut short");
			}
			byte b = message[at[0]++];
			value |= (long) (b & 0x7f) << shift;
			if ((b & 0x80) == 0) {
				return value;
			}
		}
		throw new IllegalArgumentException("a number too long");
	}

	/** At most {@code decimals} decimals, without trailing zeros. */
	private static String number(double value, int decimals) {
		return BigDecimal.valueOf(value).setScale(decimals, RoundingMode.HALF_UP).stripTrailingZeros().toPlainString();
	}
}
