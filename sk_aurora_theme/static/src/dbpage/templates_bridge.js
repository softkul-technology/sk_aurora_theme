// Stands for "@web/core/templates" on the database pages: the templates are
// read straight from the addon's XML files.
const SOURCES = ["../fx/fx_templates.xml", "../signin/backdrop.xml"];

async function parseSource(relative) {
    const reply = await fetch(new URL(relative, import.meta.url));
    const text = await reply.text();
    return new DOMParser().parseFromString(text, "text/xml");
}

const parsed = await Promise.all(SOURCES.map(parseSource));

export function getTemplate(name) {
    const selector = `[t-name="${name}"]`;
    for (const doc of parsed) {
        const node = doc.querySelector(selector);
        if (node) {
            return node;
        }
    }
    return null;
}
