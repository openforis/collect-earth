package org.openforis.collect.earth.app.service;

import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

import org.junit.jupiter.api.Test;
import org.openforis.collect.model.CollectSurvey;
import org.openforis.collect.model.CollectSurveyContext;
import org.openforis.collect.persistence.xml.CollectSurveyIdmlBinder;

import com.fasterxml.jackson.core.util.DefaultIndenter;
import com.fasterxml.jackson.core.util.DefaultPrettyPrinter;
import com.fasterxml.jackson.databind.ObjectMapper;

/**
 * The web form model of each survey the dashboard's designer is tested with (src/test/resources/designer/*.idm.xml, and
 * designer/form-models/extras.idm.xml for what those do not have), in English and Spanish, as committed in
 * designer/form-models/&lt;survey&gt;.&lt;language&gt;.json: the cloud's
 * test/formModel.test.ts builds the same model in TypeScript (src/survey/formModel.ts) and compares it with these files
 * (docs/plans/2026-12-04-same-form-in-preview-design.md, stage 2). After a change of SurveyFormModelBuilder or of a
 * survey, run this test with the environment variable UPDATE_FORM_MODELS=1 to write the files again; a missing file is
 * written, and the test fails saying so.
 */
public class SurveyFormModelFilesTest {

	private static final File DESIGNER = new File("src/test/resources/designer");
	private static final List<String> LANGUAGES = Arrays.asList("en", "es");

	@Test
	public void theFormModelsAreTheCommittedOnes() throws Exception {
		boolean update = "1".equals(System.getenv("UPDATE_FORM_MODELS"));
		DefaultIndenter lf = new DefaultIndenter("  ", "\n");
		ObjectMapper json = new ObjectMapper();
		File out = new File(DESIGNER, "form-models");
		List<File> surveys = new ArrayList<>();
		for (File folder : Arrays.asList(DESIGNER, out)) {
			File[] found = folder.listFiles((d, n) -> n.endsWith(".idm.xml"));
			surveys.addAll(Arrays.asList(found == null ? new File[0] : found));
		}
		assertTrue(surveys.size() > 1, "no survey in " + DESIGNER.getAbsolutePath());
		surveys.sort(null);
		List<String> problems = new ArrayList<>();
		for (File file : surveys) {
			String name = file.getName().substring(0, file.getName().length() - ".idm.xml".length());
			CollectSurvey survey;
			try (InputStream is = new FileInputStream(file)) {
				survey = (CollectSurvey) new CollectSurveyIdmlBinder(new CollectSurveyContext()).unmarshal(is, true);
			} catch (Exception e) {
				problems.add(name + ": not read: " + e.getMessage());
				continue;
			}
			for (String language : LANGUAGES) {
				String model = json.writer(new DefaultPrettyPrinter().withObjectIndenter(lf).withArrayIndenter(lf))
						.writeValueAsString(new SurveyFormModelBuilder(survey, language, null).build()) + "\n";
				File expected = new File(out, name + "." + language + ".json");
				if (update || !expected.exists()) {
					Files.write(expected.toPath(), model.getBytes(StandardCharsets.UTF_8));
					if (!update) {
						problems.add(expected.getName() + " was missing: written");
					}
				} else if (!model.equals(new String(Files.readAllBytes(expected.toPath()), StandardCharsets.UTF_8))) {
					problems.add(expected.getName() + " differs from the model built now (UPDATE_FORM_MODELS=1 writes it again)");
				}
			}
		}
		assertTrue(problems.isEmpty(), String.join("\n", problems));
	}
}
