/**
 * Where the site is published.
 *
 * A GitHub Pages project site is served from `/<repository>/`, never from the
 * origin root: https://iphsiibl.github.io/CodeTint/ . The build has to know
 * that path so that every absolute URL it writes into the page, and the
 * service worker's scope, land under it. Keeping the name in one place means
 * the build and the tests cannot disagree about the deployed address.
 */
export const REPOSITORY = 'CodeTint'

/** The path the built site is served from, with its leading and trailing slashes. */
export const SITE_BASE = `/${REPOSITORY}/`
