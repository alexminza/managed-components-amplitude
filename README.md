# Amplitude Managed Component

## Supported Event Types

`pageview`, `ecommerce`, `event`

## General Information

This Managed Component (MC) uses [Amplitude’s HTTP API v2](https://www.docs.developers.amplitude.com/analytics/apis/http-v2-api-quickstart/). It employs the Fetch API to send server-side requests to Amplitude’s endpoint. The MC assigns a User ID (UUID), Session ID (timestamp at the beginning of a session), and Event ID (counter) to every visitor. It uses the KV storage to save these.

---

## Tool Settings

#### API Key `string` _required_

`api_key` Used to pass your Amplitude's Project API key. See [Find your Amplitude Project API Credentials](https://www.docs.developers.amplitude.com/analytics/find-api-credentials/) for help locating your credentials.

#### Expose Identity `boolean` _optional_

`exposeIdentity` pushes the device and session IDs to `window.dataLayer` in the same response. Defaults to `false`. Requires the optional [`execute_unsafe_scripts` permission](https://managedcomponents.dev/specs/manifest/permissions/). Server-side delivery continues if permission is denied.

#### Identity Event Name `string` _optional_

`identityEventName` sets the data layer event name. Defaults to `amplitude_identity_ready`. When sharing is enabled, the component ignores regular tracks with this name.

#### Track Pageviews `boolean` _optional_

`trackPageviews` sends pageviews to Amplitude by default (`true`). Set it to `false` with `exposeIdentity` enabled to share the IDs without sending a pageview.

#### EU Data Residency `boolean` _optional_

`eu_data` For EU data residency, the project must first be set up inside [Amplitude EU](https://analytics.eu.amplitude.com/signup). Toggle on this field to change the standard endpoint with the EU residency endpoint: `https://api.eu.amplitude.com/2/httpapi`.

#### Minimun Id Length `Integer`, _optional_

`min_id_length` Use this field to override the Device IDs and User IDs minimum length. For more information, see Amplitude's docs for [Options](https://www.docs.developers.amplitude.com/analytics/apis/http-v2-api/#options).

#### Session Timeout `Integer` _optional_

`sessionTimeout` sets the inactivity limit in milliseconds. Use `1800000` to match the [Amplitude Browser SDK default](https://amplitude.com/docs/sdks/analytics/browser/browser-sdk-2/identity-and-sessions). If omitted, non-positive or invalid, the session lasts until client storage clears it.

Each pageview, custom event or ecommerce event the component processes refreshes the activity time when the timeout is enabled. A gap longer than the timeout starts a new session on the same device. The [HTTP V2 session ID](https://amplitude.com/docs/apis/analytics/http-v2#event-array-keys) is the session start in Unix milliseconds.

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

##### Insert ID `string` _optional_

`insert_id` identifies an event for [deduplication](https://amplitude.com/docs/apis/analytics/http-v2#event-deduplication). If omitted, the component uses the string `order_id` only for [Order Completed](https://amplitude.com/docs/data/sources/instrument-checkout-funnel#order-completed) events with a numeric amount. Give each refund a distinct `insert_id`.

##### User Properties `object` _optional_

`user_properties` To send `user_properties`, name your fields/event parameters with the prefix `"user_"`. For example, in WebCM: `webcm.track('event', { name: 'signup', user_name: 'My Name' })`. Since in WebCM, all event properties are automatically directed to the tool without the need for mapping configuration, the following code should add `user_name` to `user_properties`. It will omit the prefix from the property name, so it will send `name` as the key and `My Name` as the value.

##### Groups `object` _optional_

`groups` To send the `groups` property, name your fields/event parameters with the prefix `“groups_”`. For example, in WebCM: `webcm.track('event', {name: 'signup', groups_company: 'My Company Name'})`. Since in WebCM all of the event properties are automatically directed to the tool (without the need for mapping configuration), the following code should end up adding `groups_company` to `groups`. It will omit the prefix from the property name, so it will send `company` as the key and `My Company` as the value.

##### User ID `string` _optional_

`user_id` identifies a known user in [Amplitude HTTP V2](https://amplitude.com/docs/apis/analytics/http-v2#event-array-keys). For ecommerce events, the component uses the ID from the ecommerce payload when the top-level ID is missing.

---

## Ecommerce

Amplitude allows sending the following types of ecommerce properties: `price`, `quantity`, `productId`, `revenue` and `revenueType`. You can see their definitions [here](https://www.docs.developers.amplitude.com/analytics/apis/http-v2-api/#keys-for-the-event-argument). In this implementation we do not use the `price` property.

This MC reports revenue only for the following ecommerce events with a numeric amount.

1. Order Completed
2. Order Refunded

Set `name` to the exact event name. Refunds report negative revenue. Other events, such as `Checkout Started`, keep amounts in `event_properties` without reporting revenue.

1. The MC uses `revenue` (including zero), then `total`, then `value`. [Zaraz](https://developers.cloudflare.com/zaraz/web-api/ecommerce/#list-of-supported-parameters) and [Segment](https://www.twilio.com/docs/segment/connections/spec/ecommerce/v2#order-completed) define `revenue` excluding shipping and tax.
2. `products` - an array of products and their details
3. `currency` - a three-letter currency code, sent in uppercase

So for example, in WebCM the following snippet:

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

The resulting [HTTP V2 event](https://amplitude.com/docs/apis/analytics/http-v2#event-array-keys) includes these top-level fields.

- `insert_id`: `1234`
- `productId`: `1111product,2222product`
- `quantity`: `4`
- `revenue`: `25.0`
- `revenueType`: `Purchase`
- `currency`: `USD`

---

## Browser Identity Sharing

Keep a `pageview` action on the first page load and apply the same consent rules as for other analytics actions. With `exposeIdentity` enabled, the browser receives a message like this one.

```json
{
  "event": "amplitude_identity_ready",
  "amplitude_identity": { "deviceId": "example-device", "sessionId": 1700000000000 }
}
```

Pageviews share the device ID they use. If another event starts a new session, the component shares the stored device ID when available. Repeated pairs on the same document are suppressed.

Initialize the [Browser SDK](https://amplitude.com/docs/sdks/analytics/browser/browser-sdk-2/identity-and-sessions) once. When the pair changes, compare both IDs and call `setDeviceId` or `setSessionId` for each changed value.
