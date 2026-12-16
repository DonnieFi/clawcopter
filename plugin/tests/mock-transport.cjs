'use strict';

function createMockTransport({ responses = {}, error = null } = {}) {
  const calls = [];
  return {
    calls,
    async call(request) {
      calls.push(request);
      if (error) throw error;
      const payload = responses[request.command];
      return payload === undefined ? { schema: 'mock.v1', echo: request.command } : payload;
    },
  };
}

module.exports = { createMockTransport };
