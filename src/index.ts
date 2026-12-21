import { ComponentSettings, Manager, MCEvent } from '@managed-components/types'
import UAParser from 'ua-parser-js'
import { shareIdentity } from './identity'

// Get the user ID stored in the client, if it does not exist, then do not set it.
const getUserId = (event: MCEvent): string | null => {
  const userId = event.payload.user_id
  if (!userId) {
    return null
  }
  return userId
}

const getDeviceId = (
  { client, payload }: MCEvent,
  persistOverride: boolean
) => {
  const stored = client.get('device_id')
  const supplied = payload.device_id && String(payload.device_id)
  const deviceId = supplied || stored || crypto.randomUUID()
  if (deviceId !== stored && (!supplied || persistOverride)) {
    client.set('device_id', deviceId, { scope: 'infinite' })
  }
  return deviceId
}

// Get the Event ID stored in the client, add +1 to it, and set the new value in the client
const getEventId = (event: MCEvent) => {
  const { client } = event
  let eventId = parseInt(client.get('event_id') as string) || 1
  eventId++
  client.set('event_id', eventId.toString(), { scope: 'infinite' })
}

export default async function (manager: Manager, settings: ComponentSettings) {
  const value = settings.sessionTimeout
  const timeout = typeof value === 'string' ? Number(value) : value
  const sessionTimeout =
    Number.isSafeInteger(timeout) && timeout > 0 ? timeout : 0

  const getSessionId = ({ client }: MCEvent) => {
    const id = client.get('session_id')
    const now = Date.now()
    if (sessionTimeout) {
      const lastActivity = Number(client.get('last_activity') ?? id)
      client.set('last_activity', String(now), { scope: 'session' })
      if (id && now - lastActivity <= sessionTimeout) return id
    } else if (id) {
      return id
    }

    const sessionId = String(now)
    client.set('session_id', sessionId, { scope: 'session' })
    return sessionId
  }

  const getEventData = (
    event: MCEvent,
    pageview: boolean,
    deviceId: string,
    sessionId: string,
    ecomPayload?: MCEvent['payload']
  ) => {
    const { client } = event
    const parsedUserAgent = UAParser(client.userAgent)
    const payload = ecomPayload ? ecomPayload : event.payload
    // eventData builds the eventData object to be used in the request body
    const userId = getUserId(event) || payload.user_id
    if (ecomPayload && userId) ecomPayload.user_id = userId
    delete payload.eu_data

    const eventData = {
      event_type: pageview ? 'pageview' : payload.event_type,
      ...(userId && {
        user_id: userId,
      }),
      event_properties: { url: client.url },
      user_properties: {},
      groups: {},
      language: client.language,
      ip: client.ip,
      event_id: getEventId(event),
      session_id: exposeIdentity ? Number(sessionId) : sessionId,
      os_name: parsedUserAgent.os.name,
      os_version: parsedUserAgent.os.version,
      device_manufacturer: parsedUserAgent.device.vendor,
      device_model: parsedUserAgent.device.model,
      device_id: deviceId,
      ...(payload.app_version && {
        app_version: payload.app_version,
      }),
      ...(payload.insert_id && {
        insert_id: payload.insert_id,
      }),
      ...getRevenue(event, ecomPayload),
      ...(payload.productId && { productId: payload.productId }),
      ...(payload.quantity && { quantity: payload.quantity }),
    }

    for (const [key, value] of Object.entries(payload)) {
      if (key.startsWith('user_')) {
        eventData.user_properties[key.substring(5)] = value
      } else if (key.startsWith('groups_')) {
        eventData.groups[key.substring(7)] = value
      } else {
        eventData.event_properties[key] = value
      }
    }
    return eventData
  }

  const getRevenue = (event: MCEvent, ecommerce?: MCEvent['payload']) => {
    if (!ecommerce) {
      const { revenue, revenueType } = event.payload
      return {
        ...(revenue && { revenue }),
        ...(revenueType && { revenueType }),
      }
    }

    const refund = event.name === 'Order Refunded'
    if (!refund && event.name !== 'Order Completed') return {}

    const amount = ecommerce.revenue ?? ecommerce.total ?? ecommerce.value
    return {
      ...(amount != null && { revenue: refund ? -Math.abs(amount) : amount }),
      revenueType: refund ? 'Refund' : 'Purchase',
    }
  }

  const ecomDataMap = ({ payload, name }: MCEvent) => {
    const { ecommerce, ...fields } = payload
    const result = { ...fields, ...ecommerce, event_type: name }
    const products: { product_id: string; quantity: number | string }[] =
      result.products
    if (Array.isArray(products) && products.length) {
      result.productId = products.map(product => product.product_id).join()
      result.quantity ??= products.reduce(
        (sum, product) => sum + parseInt(String(product.quantity), 10),
        0
      )
    }
    return result
  }

  const exposeIdentity =
    settings.exposeIdentity === true || settings.exposeIdentity === 'true'
  const trackPageviews =
    settings.trackPageviews !== false && settings.trackPageviews !== 'false'
  const name = settings.identityEventName
  const identityEventName =
    typeof name === 'string' && name.trim()
      ? name.trim()
      : 'amplitude_identity_ready'

  const handleEvent = (type: string, event: MCEvent) => {
    const pageview = type === 'pageview'
    if (pageview && !trackPageviews && !exposeIdentity) return

    // Data layer compatibility mode may forward this component's own push.
    if (
      exposeIdentity &&
      type === 'event' &&
      event.payload.event_type === identityEventName
    ) {
      return
    }

    const previous =
      exposeIdentity && !pageview && event.client.get('session_id')
    const sessionId = getSessionId(event)
    const deviceId = getDeviceId(event, exposeIdentity && pageview)
    if (!pageview || trackPageviews) {
      const isEUEndpoint = !!event.payload.eu_data
      const ecommerce = type === 'ecommerce' ? ecomDataMap(event) : undefined
      const data = getEventData(event, pageview, deviceId, sessionId, ecommerce)
      sendEvent(data, isEUEndpoint)
    }
    if (exposeIdentity && (pageview || sessionId !== previous)) {
      shareIdentity(
        event.client,
        identityEventName,
        deviceId,
        Number(sessionId)
      )
    }
  }

  for (const type of ['pageview', 'event', 'ecommerce']) {
    manager.addEventListener(type, event => handleEvent(type, event))
  }

  // sendEvent function is the main functions to send a server side request
  const sendEvent = async (eventData: any, isEUEndpoint: boolean) => {
    const requestBody = {
      api_key: settings.api_key,
      ...(settings.min_id_length && {
        options: { min_id_length: settings.min_id_length },
      }), //if user configured a min_id_length in the options, include the options object
      events: [eventData],
    }

    const endpoint = isEUEndpoint
      ? 'https://api.eu.amplitude.com/2/httpapi'
      : 'https://api2.amplitude.com/2/httpapi'

    manager.fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(requestBody),
    })
  }
}
