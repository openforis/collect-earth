package org.openforis.collect.earth.app.server.api;

import java.io.IOException;
import java.util.Arrays;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.TypeMismatchException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.validation.BindException;
import org.springframework.web.HttpMediaTypeNotSupportedException;
import org.springframework.web.bind.ServletRequestBindingException;
import org.springframework.web.bind.annotation.ControllerAdvice;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.multipart.support.MissingServletRequestPartException;
import org.springframework.web.server.ResponseStatusException;

/**
 * The errors of the API as {@code {error, message, details}}, which the pages show (api.ts): an ApiException is a
 * problem the user can act on, a request Spring cannot make sense of a bad request, anything else a fault, logged (and
 * so sent to Sentry, as every error of the log is).
 * <p>
 * Only for the controllers of this package: the others fail as they always did.
 */
@ControllerAdvice(basePackageClasses = ApiExceptionHandler.class)
public class ApiExceptionHandler {

	private final Logger logger = LoggerFactory.getLogger(ApiExceptionHandler.class);

	@ExceptionHandler(ApiException.class)
	public ResponseEntity<Map<String, String>> expected(ApiException e) {
		return ResponseEntity.status(e.getStatus()).body(body(e.getCode(), e.getMessage(), null));
	}

	/**
	 * The requests Spring rejects before or while calling the controller: malformed JSON, a parameter missing or of the
	 * wrong type (MethodArgumentTypeMismatchException, MissingServletRequestParameterException), a body that does not
	 * validate (MethodArgumentNotValidException), a content type that cannot be read. The handler for Exception would
	 * otherwise take them, as it runs before DefaultHandlerExceptionResolver, and report a fault of the page's as one of
	 * Collect Earth's.
	 */
	@ExceptionHandler({ HttpMessageNotReadableException.class, TypeMismatchException.class,
			ServletRequestBindingException.class, BindException.class, HttpMediaTypeNotSupportedException.class,
			MissingServletRequestPartException.class })
	public ResponseEntity<Map<String, String>> badRequest(Exception e) {
		logger.debug("The API was sent a request it cannot read", e);
		return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(body("bad-request", e.getMessage(), null));
	}

	/**
	 * A controller that answers a status of its own, such as 404 for a plot that is not there. Read as a number, as a
	 * ResponseStatusException can carry one HttpStatus has no constant for, and getStatus() throws for it.
	 */
	@ExceptionHandler(ResponseStatusException.class)
	public ResponseEntity<Map<String, String>> withStatus(ResponseStatusException e) {
		int code = e.getRawStatusCode();
		HttpStatus status = HttpStatus.resolve(code);
		String error = status != null ? status.name().toLowerCase(Locale.ENGLISH).replace('_', '-') : "status-" + code;
		return ResponseEntity.status(code).headers(e.getResponseHeaders()).body(body(error, e.getReason(), null));
	}

	/**
	 * A fault, except when the page went away while the answer was being written (closed, reloaded, a request
	 * cancelled): the response cannot be written to any more, and nothing failed, so it is not reported. Recognised by
	 * name, as Spring 5.3.27 has no AsyncRequestNotUsableException and Jetty's and Tomcat's are not on the class path.
	 */
	@ExceptionHandler(Exception.class)
	public ResponseEntity<Map<String, String>> unexpected(Exception e) {
		if (isClientGone(e)) {
			logger.debug("The page went away before the API answered", e);
			return null;
		}
		logger.error("The API failed", e);
		// the class says something when the exception has no message, as a NullPointerException often has not
		String details = e.getMessage() != null ? e.getMessage() : e.getClass().getName();
		return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR).body(body("internal", null, details));
	}

	private static final Set<String> CLIENT_GONE_CLASSES = new HashSet<>(Arrays.asList(
			"AsyncRequestNotUsableException", "EofException", "ClientAbortException"));

	static boolean isClientGone(Throwable e) {
		// Bounded: a cycle of causes (A to B to A) looped for ever
		int depth = 0;
		for (Throwable t = e; t != null && depth++ < 50; t = t.getCause() == t ? null : t.getCause()) {
			if (CLIENT_GONE_CLASSES.contains(t.getClass().getSimpleName())) {
				return true;
			}
			if (t instanceof IOException && t.getMessage() != null) {
				String message = t.getMessage().toLowerCase(Locale.ENGLISH);
				if (message.contains("broken pipe") || message.contains("connection reset")
						|| message.contains("connection was aborted")) {
					return true;
				}
			}
		}
		return false;
	}

	private static Map<String, String> body(String error, String message, String details) {
		Map<String, String> body = new LinkedHashMap<>();
		body.put("error", error);
		body.put("message", message);
		body.put("details", details);
		return body;
	}
}
