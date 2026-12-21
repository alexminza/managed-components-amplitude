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

Initialize the browser SDK once with the first pair. Repeated pageviews with the same pair on the same document are suppressed. When the component starts a new session on that document, the message includes `amplitude_identity.sessionChanged: true` for the same device. Use the SDK's `setSessionId` for that change.

The handoff requires a browser that processes the response. HTTP API callers must handle returned client state themselves.

#### EU Data Residency `boolean` _optional_

`eu_data` For EU data residency, the project must first be set up inside [Amplitude EU](https://analytics.eu.amplitude.com/signup). Toggle on this field to change the standard endpoint with the EU residency endpoint: `https://api.eu.amplitude.com/2/httpapi`.

#### Minimun Id Length `Integer`, _optional_

`min_id_length` Use this field to override the Device IDs and User IDs minimum length. For more information, see Amplitude's docs for [Options](https://www.docs.developers.amplitude.com/analytics/apis/http-v2-api/#options).

#### Session inactivity timeout `integer` _optional_

`sessionTimeout` sets the inactivity limit in milliseconds. Use `1800000` for the [Amplitude Browser SDK default](https://amplitude.com/docs/sdks/analytics/browser/browser-sdk-2/identity-and-sessions). If omitted or set to a non-positive or invalid value, the stored session lasts until client storage clears it.

With a timeout, each pageview, custom event or ecommerce event handled by the component refreshes the last activity time. The first event after a gap longer than the limit starts a new session on the same device. At the exact limit the session continues. If no activity time exists yet, the session start is used. Activity visible only to a browser SDK cannot refresh this timer.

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

`user_id` identifies a known user. For ecommerce events the component uses the top-level `user_id` first and falls back to `ecommerce.user_id`. It omits `user_id` if neither is supplied.

---

## Ecommerce

Only `Order Completed` and `Order Refunded` report [Amplitude revenue](https://amplitude.com/docs/apis/analytics/http-v2#event-array-keys). Other ecommerce events such as `Checkout Started` keep the original amounts in `event_properties`. They do not set top-level `revenue` or `revenueType`.

The component uses the first supplied amount in this order — `revenue`, `total`, then `value`. An explicit zero takes precedence. Completed orders use `Purchase`. Refunds use `Refund` and a negative amount. Supply the amount refunded for a partial refund.

When `products` is present, the component joins product IDs and sums quantities unless an explicit quantity is provided.

For example, this WebCM call reports a purchase of 25 USD.

```javascript
webcm.track('ecommerce', {
  name: 'Order Completed',
  order_id: '1234',
  total: 30.0,
  revenue: 25.0,
  shipping: 3,
  tax: 2,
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

The resulting Amplitude event contains these properties.
- `$productId`: `1111product,2222product`
- `$quantity`: `4`
- `$revenue`: `25.0`
- `$revenueType`: `Purchase`

---
