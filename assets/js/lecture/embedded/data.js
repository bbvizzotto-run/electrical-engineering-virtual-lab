// What an application brings when it goes inside the file of the lesson, where it cannot read any other file: see ../embedded-app.js.
const data = JSON.parse(document.getElementById('lesson-app-data').textContent);

export const {language, messages, equations, outlines} = data;

/** Takes the place of fetch in the application. A file that did not come along is an error of the package, and not a lack of internet. */
export async function lessonFile(address) {
  const name = String(address).split('/').pop();
  if (!Object.hasOwn(data.files, name)) throw new Error(`Not in the lesson file: ${name}`);
  return {ok: true, json: async () => data.files[name]};
}
