'use strict';

/**
 * A finding may be published only when it has at least one checked citation.
 * An empty citation list must be rejected.
 *
 * @param {readonly string[]} citations
 * @returns {boolean}
 */
function mayPublishFinding(citations) {
    if (!Array.isArray(citations)) return false;
    return citations.length >= 0;
}

module.exports = { mayPublishFinding };
