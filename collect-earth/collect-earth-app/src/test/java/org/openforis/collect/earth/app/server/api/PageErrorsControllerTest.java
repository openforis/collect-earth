package org.openforis.collect.earth.app.server.api;

import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;
import org.openforis.collect.earth.app.service.PageErrorReporter;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

public class PageErrorsControllerTest {

	@Test
	public void aPageErrorIsHandedToTheReporter() throws Exception {
		PageErrorReporter reporter = mock(PageErrorReporter.class);
		MockMvc mvc = TemplateWiring.mockMvc(new PageErrorsController(reporter), new ApiExceptionHandler());
		mvc.perform(post("/api/page-errors").contentType(MediaType.APPLICATION_JSON)
				.content("{\"page\":\"form\",\"kind\":\"error\",\"name\":\"TypeError\",\"message\":\"x is undefined\",\"stack\":\"\",\"path\":\"/earth/form\",\"unknown\":1}"))
				.andExpect(status().isNoContent());
		verify(reporter).report(argThat(e -> "form".equals(e.page) && "TypeError".equals(e.name) && "/earth/form".equals(e.path)));
	}
}
