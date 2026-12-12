package org.openforis.collect.earth.app.server.api;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * A handler is reached by its own path only, with the handler mapping of the server's template: web.xml's guard
 * (OwnPagesOnlyFilter) matches paths as written, and /save-data-expanded/ reaching the handler of /save-data-expanded
 * let any site's page save a plot's data, past the guard.
 */
public class TrailingSlashTest {

	@RestController
	public static class Saving {
		@PostMapping("/save-data-expanded")
		public String save() {
			return "saved";
		}
	}

	@Test
	public void aPathWithASlashAddedIsNotTheHandlersPath() throws Exception {
		MockMvc mvc = TemplateWiring.mockMvc(new Saving());
		mvc.perform(post("/save-data-expanded")).andExpect(status().isOk()).andExpect(content().string("saved"));
		mvc.perform(post("/save-data-expanded/")).andExpect(status().isNotFound());
	}
}
