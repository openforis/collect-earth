package org.openforis.collect.earth.app.server;

import java.io.IOException;
import java.util.Set;

import javax.servlet.Filter;
import javax.servlet.FilterChain;
import javax.servlet.FilterConfig;
import javax.servlet.ServletException;
import javax.servlet.ServletRequest;
import javax.servlet.ServletResponse;
import javax.servlet.http.HttpServletRequest;
import javax.servlet.http.HttpServletResponse;


/**
 * The headers Google Earth Web's page needs to show the plots map in a frame, and the cross-origin answers of the
 * Planet imagery page.
 * <p>
 * The Planet page (resources/collectPlanetHtml.fmt) is a file the browser opens (its origin is "null") and asks this
 * server for its tiles: those two endpoints, which a random token guards (PlacemarkPlanetImagery), answer any origin.
 * No other does: a "*" on every answer let any site read what this server answers (the plots, their data), the
 * Origin of its request being none Jetty's cross-origin filter allows. Those it allows (this computer's pages, Google
 * Earth Web) get their answer from that filter.
 */
public class GoogleEarthHeaderFilter implements Filter{

	/** The endpoints of the Planet page, a local file */
	static final Set<String> ANY_ORIGIN = Set.of("/planetTileUrl", "/planetAvailableImagery"); //$NON-NLS-1$ //$NON-NLS-2$

	@Override
	public void init(FilterConfig filterConfig) throws ServletException {
	}

	@Override
	public void doFilter(ServletRequest request, ServletResponse response, FilterChain chain)
			throws IOException, ServletException {

			// The plots map in a panel of Google Earth Web's page, which is cross-origin isolated (COEP credentialless):
			// a frame in it loads only if it allows it, and is isolated itself
			if ("iframe".equals(((HttpServletRequest) request).getHeader("Sec-Fetch-Dest"))) {
				((HttpServletResponse) response).setHeader("Cross-Origin-Resource-Policy", "cross-origin");
				((HttpServletResponse) response).setHeader("Cross-Origin-Embedder-Policy", "credentialless");
			}

			HttpServletRequest http = (HttpServletRequest) request;
			if (ANY_ORIGIN.contains(http.getServletPath() + (http.getPathInfo() == null ? "" : http.getPathInfo()))) { //$NON-NLS-1$
				// Before the answer is written: set after it, a header is lost once the answer is sent
				((HttpServletResponse) response).setHeader("Access-Control-Allow-Origin", "*"); //$NON-NLS-1$ //$NON-NLS-2$
				((HttpServletResponse) response).setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS"); //$NON-NLS-1$ //$NON-NLS-2$
				((HttpServletResponse) response).setHeader("Access-Control-Allow-Headers", "Origin, Content-Type"); //$NON-NLS-1$ //$NON-NLS-2$
			}

	        chain.doFilter(request, response);
	}

	@Override
	public void destroy() {

	}

}
