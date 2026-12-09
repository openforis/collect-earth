import { zipSync, strToU8 } from "fflate";
import { describe, expect, it } from "vitest";
import { cepSurvey, cepSurveyName, fileBaseName, freeName, handOverProjectFile, surveyNameOfIdml, surveyUriOfIdml, takeProjectFile } from "./newProjectView";

const idml = (inside: string) => `<?xml version="1.0" encoding="UTF-8"?><survey xmlns="http://www.openforis.org/idml/3.0">${inside}<schema/></survey>`;

describe("a new project is named as its survey", () => {
  it("reads the survey's label in the language asked, else the one without a language, else the first", () => {
    const xml = idml('<project xml:lang="es">Bosques &amp; suelos</project><project xml:lang="en">Forests  and\\n soils</project><uri>http://x/forests</uri>');
    expect(surveyNameOfIdml(xml, "es")).toBe("Bosques & suelos");
    expect(surveyNameOfIdml(xml, "en")).toBe("Forests and\\n soils");
    expect(surveyNameOfIdml(xml, "fr")).toBe("Bosques & suelos");
    expect(surveyNameOfIdml(idml('<project xml:lang="es">Uno</project><project>Plain &#233;</project>'), "fr")).toBe("Plain é");
  });

  it("takes the last part of the URI without a label, or nothing", () => {
    expect(surveyNameOfIdml(idml("<project></project><uri>http://www.openforis.org/idm/forest_2027/</uri>"), "en")).toBe("forest_2027");
    expect(surveyNameOfIdml(idml(""), "en")).toBeNull();
  });

  it("reads it from a project file, and gives null for one without a survey or no zip", async () => {
    const cep = zipSync({ "placemark.idm.xml": strToU8(idml("<project>Mapathon 2027</project>")), "grid/a.csv": strToU8("id\n1") });
    expect(await cepSurveyName(new Blob([cep]), "en")).toBe("Mapathon 2027");
    expect(await cepSurveyName(new Blob([zipSync({ "x.txt": strToU8("x") })]), "en")).toBeNull();
    expect(await cepSurveyName(new Blob(["not a zip"]), "en")).toBeNull();
    expect(fileBaseName("C:\\\\work\\\\My survey.v2.cep")).toBe("My survey.v2");
  });

  it("hands the file to its project's Survey form once", () => {
    const file = new File(["x"], "a.cep");
    handOverProjectFile("p1", file);
    expect(takeProjectFile("p2")).toBeNull();
    expect(takeProjectFile("p1")).toBe(file);
    expect(takeProjectFile("p1")).toBeNull();
  });

  it("reads the survey's URI, which tells surveys apart", async () => {
    expect(surveyUriOfIdml(idml("<project>A</project><uri> http://www.openforis.org/idm/a&amp;b </uri>"))).toBe("http://www.openforis.org/idm/a&b");
    expect(surveyUriOfIdml(idml("<project>A</project>"))).toBeNull();
    const cep = zipSync({ "placemark.idm.xml": strToU8(idml("<project>Mapathon</project><uri>http://x/m</uri>")) });
    expect(await cepSurvey(new Blob([cep]), "en")).toEqual({ name: "Mapathon", uri: "http://x/m" });
  });

  it("gives a name not taken yet", () => {
    expect(freeName("Forest", ["Other"])).toBe("Forest");
    expect(freeName("Forest", ["forest ", "Forest (2)"])).toBe("Forest (3)");
  });
});
