# Amplitude Managed Component

## Supported Event Types

`pageview`, `ecommerce`, `event`

## General Information

This Managed Component sends events through [Amplitude HTTP V2](https://amplitude.com/docs/apis/analytics/http-v2). It stores a device ID and a session start timestamp in client storage. Applications can supply a user ID for known users.

---

## Tool Settings

#### API Key `string` _required_

`api_key` Used to pass your Amplitude's Project API key. See [Find your Amplitude Project API Credentials](https://www.docs.developers.amplitude.com/analytics/find-api-credentials/) for help locating your credentials.

#### Browser identity sharing _optional_

| Setting | Default | Effect |
| --- | --- | --- |
| `exposeIdentity` | `false` | Push the resolved device and session IDs to `window.dataLayer` in the same response. Requires the optional `execute_unsafe_scripts` permission. |
| `identityEventName` | `amplitude_identity_ready` | Name of the data layer event. Reserve this name for the handoff. The component ignores regular tracks with this name while sharing is enabled. |
| `trackPageviews` | `true` | Send pageviews to Amplitude. Set to `false` with `exposeIdentity` enabled to initialize identity without sending a pageview. |

Keep a `pageview` action on the first page load, including when `trackPageviews` is disabled. Apply the same consent rules to that action as to other analytics actions. Denying script execution leaves server-side event delivery enabled.

For example, with `identityEventName` set to `analytics_ready`, the browser receives this message.

```js
{
  event: 'analytics_ready',
  amplitude_identity: { deviceId: 'example-device', sessionId: 1700000000000 }
}
```

Initialize the [Browser SDK](https://amplitude.com/docs/sdks/analytics/browser/browser-sdk-2/identity-and-sessions) once with the first pair. Repeated pageviews with the same pair on the same document are suppressed. For a new session on the same device, the message includes `amplitude_identity.sessionChanged: true`. Use `setSessionId` for that change.

With sharing enabled, a valid `device_id` override on a pageview, track or ecommerce event becomes the stored device ID. If the device changes, update the SDK with `setDeviceId` and check the session ID too. Without sharing, an override applies only to its event. Overrides that fail [HTTP V2 ID requirements](https://amplitude.com/docs/apis/analytics/http-v2#device-ids-and-user-ids-minimum-length) fall back to a valid stored or generated ID.

The handoff requires a browser that processes the response. HTTP API callers must handle returned client state themselves.

#### EU Data Residency `boolean` _optional_

`eu_data` For EU data residency, the project must first be set up inside [Amplitude EU](https://analytics.eu.amplitude.com/signup). Toggle on this field to change the standard endpoint with the EU residency endpoint: `https://api.eu.amplitude.com/2/httpapi`.

#### Minimum ID length `integer` _optional_

`min_id_length` overrides the [HTTP V2 minimum for user and device IDs](https://amplitude.com/docs/apis/analytics/http-v2#device-ids-and-user-ids-minimum-length). The default is five characters. Use the same minimum in any Browser SDK that shares these IDs.

#### Session inactivity timeout `integer` _optional_

`sessionTimeout` sets the inactivity limit in milliseconds. Use `1800000` for the [Amplitude Browser SDK default](https://amplitude.com/docs/sdks/analytics/browser/browser-sdk-2/identity-and-sessions). If omitted or set to a non-positive or invalid value, the stored session lasts until client storage clears it.

With a timeout, each pageview, custom event or ecommerce event handled by the component refreshes the last activity time. The first event after a gap longer than the limit starts a new session on the same device. At the exact limit the session continues. If no activity time exists yet, the session start is used. Activity visible only to a browser SDK cannot refresh this timer.

The component sends [HTTP V2 numeric identifiers](https://amplitude.com/docs/apis/analytics/http-v2#event-array-keys). `session_id` is the session start in Unix milliseconds. `event_id` is a client counter that starts at 1 and continues across sessions while stored.

## Fields Description

Fields are properties that can/must be sent with certain events.

### Required Fields

##### Event Type `string` _required_

`event_type` Amplitude's `event_type` property should be holding the event name. In this implementation, the event name will be set to 'pageview' for a pageview event type. In case of event or ecommerce event types, it will recieve `payload.event_type`. For example, in WebCM, `webcm.track('event', {event_type: 'signup'})` will result in sending `event_type: 'signup'`.

---

### Optional Fields

Amplitude distinguishes between Event Properties, User Properties, and Group Properties. To use these features, follow the instructions below.

##### Event Properties `object` _optional_

`event_properties` All Properties are by default sent as `event_properties`. This is true with the exception of properties that begin with `user_` or `groups_` prefixes.

##### User Properties `object` _optional_

`user_properties` To send `user_properties`, name your fields/event parameters with the prefix `"user_"`. For example, in WebCM: `webcm.track('event', { name: 'signup', user_name: 'My Name' })`. Since in WebCM, all event properties are automatically directed to the tool without the need for mapping configuration, the following code should add `user_name` to `user_properties`. It will omit the prefix from the property name, so it will send `name` as the key and `My Name` as the value.

##### Groups `object` _optional_

`groups` To send the `groups` property, name your fields/event parameters with the prefix `“groups_”`. For example, in WebCM: `webcm.track('event', {name: 'signup', groups_company: 'My Company Name'})`. Since in WebCM all of the event properties are automatically directed to the tool (without the need for mapping configuration), the following code should end up adding `groups_company` to `groups`. It will omit the prefix from the property name, so it will send `company` as the key and `My Company` as the value.

##### User ID `string` _optional_

`user_id` identifies a known user. The first valid ID wins, starting with the top-level `user_id` and then `ecommerce.user_id`. The component sends the same string in [HTTP V2 `user_id`](https://amplitude.com/docs/apis/analytics/http-v2#event-array-keys) and `user_properties.id`. It converts safe integers to strings and omits both fields when neither ID is usable. Supply IDs with leading zeros or more than 15 digits as strings.

---

## Ecommerce

Only `Order Completed` and `Order Refunded` with a numeric amount report revenue. Funnel events such as `Checkout Started` and orders without an amount keep their amounts and products in `event_properties`. The component sends [HTTP V2 revenue fields](https://amplitude.com/docs/apis/analytics/http-v2#event-array-keys) together so a product ID or revenue type never appears on its own.

The component prefers `revenue`, including zero. [Zaraz](https://developers.cloudflare.com/zaraz/web-api/ecommerce/#list-of-supported-parameters) and [Segment Ecommerce V2](https://www.twilio.com/docs/segment/connections/spec/ecommerce/v2#order-completed) define it as revenue excluding shipping and tax. If omitted, the component falls back to `total` (which can include shipping and tax), then `value`. The original fields stay in `event_properties`. Supply the actual amount refunded for a partial refund. Refunds use negative revenue.

Use a three-letter ISO 4217 currency code. The component uppercases it, joins product IDs and sums whole quantities unless an explicit quantity is supplied. Product prices stay in `event_properties` so they cannot override the order amount.

Following [Amplitude's checkout guide](https://amplitude.com/docs/data/sources/instrument-checkout-funnel#order-completed), a completed order uses `order_id` as `insert_id` unless you provide one. Give each refund its own `insert_id` so partial refunds on the same order remain distinct.

For example, this WebCM call reports a purchase of 25 USD.

```javascript
webcm.track('ecommerce', {
  name: 'Order Completed',
  order_id: '1234',
  total: 30.0,
  revenue: 25.0,
  shipping: 3,
  tax: 2,
  discount: 5,
  coupon: 'winter-sale',
  currency: 'USD',
  products: [
    {
      product_id: '1111product',
      sku: '1234',
      name: 'Shorts',
      price: 10,
      quantity: 2,
      category: 'shorts',
    },
    {
      product_id: '2222product',
      sku: '5678',
      name: 'T-shirt',
      price: 5,
      quantity: 2,
      category: 'T-shirts',
    },
  ],
})
```

The resulting HTTP V2 event includes the following top-level fields.

```json
{
  "insert_id": "1234",
  "productId": "1111product,2222product",
  "quantity": 4,
  "revenue": 25,
  "revenueType": "Purchase",
  "currency": "USD"
}
```

---
