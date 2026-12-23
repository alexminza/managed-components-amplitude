import { handleRequest } from 'managed-component-to-cloudflare-worker/src/handler'
import component from './src/index'

export default {
  fetch(request, env, ctx) {
    return handleRequest(request, ctx, env, component)
  },
}
