package org.openforis.collect.earth.app.server;

import java.io.IOException;

import javax.servlet.Filter;
import javax.servlet.FilterChain;
import javax.servlet.FilterConfig;
import javax.servlet.ServletException;
import javax.servlet.ServletRequest;
import javax.servlet.ServletResponse;
import javax.servlet.http.HttpServletRequest;
import javax.servlet.http.HttpServletResponse;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

public class GoogleEarthHeaderFilter implements Filter{

	Logger logger = LoggerFactory.getLogger(GoogleEarthHeaderFilter.class );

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

	        chain.doFilter(request, response);

	       ((HttpServletResponse) response).setHeader("Access-Control-Allow-Origin" , "*");
	       ((HttpServletResponse) response).setHeader("Access-Control-Allow-Methods" , "GET, POST, PATCH, PUT, DELETE, OPTIONS");
	       ((HttpServletResponse) response).setHeader("Access-Control-Allow-Headers" , "Origin, Content-Type, X-Auth-Token");

	       logger.debug( "Added Acces control origin to " + ( ( HttpServletRequest)request).getRequestURI() );
	}

	@Override
	public void destroy() {

	}

}
