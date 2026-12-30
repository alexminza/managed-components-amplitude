# Amplitude Managed Component

## Supported Event Types

`pageview`, `ecommerce`, `event`

## General Information

This Managed Component (MC) uses [Amplitude’s HTTP API v2](https://www.docs.developers.amplitude.com/analytics/apis/http-v2-api-quickstart/). It employs the Fetch API to send server-side requests to Amplitude’s endpoint. The MC stores the device ID, session ID and event counter in client storage. The application supplies the user ID.

### Zaraz identity workaround

Zaraz can send an automatic pageview and a queued `zaraz.track()` from one browser request to separate Worker invocations. Both can read empty storage and generate different IDs for one visit. See [Cloudflare adapter #37](https://github.com/cloudflare/managed-component-to-cloudflare-worker/issues/37).

In the custom tool’s **Default Fields**, map [Zaraz Random Number](#zaraz-random-number-string-optional) and [Zaraz Timestamp](#zaraz-timestamp-milliseconds-string-optional) for all actions. No Context Enricher is required.

- **Device ID** — If neither an explicit nor a stored device ID exists, both calls derive the same [UUIDv5](https://www.rfc-editor.org/rfc/rfc9562.html#section-5.5) from `<zaraz_timestamp_ms>-<zaraz_random>` using a fixed namespace. If either field is missing, each call generates its own UUIDv4. [Cloudflare #38](https://github.com/cloudflare/managed-component-to-cloudflare-worker/issues/38) requests a shared UUIDv4.
- **Session ID** — When the session is missing or has [expired](https://github.com/managed-components/amplitude/issues/23), both calls use `zaraz_timestamp_ms`. Without it, each call uses its own clock.

The component [shares the IDs directly with the data layer](https://github.com/managed-components/amplitude/issues/20) when enabled. Both calls can push the same ID pair. This workaround only coordinates events within one browser request.

**When to remove** — After Cloudflare fixes #37, test in Zaraz Preview with both fields unset. Verify that a pageview and a queued event share both IDs on a fresh visit and after session expiry. Remove the workaround only if the device ID also survives session expiry.

### Zaraz configuration workarounds

- Use a manual **Event** action with **All Tracks** because the automated **Events** action skips the `event` listener. [Cloudflare #34](https://github.com/cloudflare/managed-component-to-cloudflare-worker/issues/34)
- Enter the Amplitude project API key directly in `api_key`. Zaraz can pass unresolved variable references to the Worker. [Cloudflare #35](https://github.com/cloudflare/managed-component-to-cloudflare-worker/issues/35)

---

## Tool Settings

#### API Key `string` _required_

`api_key` Used to pass your Amplitude's Project API key. See [Find your Amplitude Project API Credentials](https://www.docs.developers.amplitude.com/analytics/find-api-credentials/) for help locating your credentials.

#### Share Device and Session IDs `boolean` _optional_

`data_layer_identity` Toggle on this field to share the [Amplitude device and session IDs](https://amplitude.com/docs/sdks/analytics/browser/browser-sdk-2/identity-and-sessions) with other tags through the data layer on each pageview and whenever an event starts a new session. If you set a session timeout, the event includes it in milliseconds as `amplitude_identity.sessionTimeout`. ID sharing is off by default and requires [permission to run scripts in the browser](https://managedcomponents.dev/specs/manifest/permissions/).

#### Data Layer Event Name `string` _optional_

`data_layer_event_name` Use this field to change the name of the data layer event that shares the device and session IDs. The default is `amplitude_identity`.

#### EU Data Residency `boolean` _optional_

`eu_data` For EU data residency, the project must first be set up inside [Amplitude EU](https://analytics.eu.amplitude.com/signup). Toggle on this field to change the standard endpoint with the EU residency endpoint: `https://api.eu.amplitude.com/2/httpapi`.

#### Minimun Id Length `Integer`, _optional_

`min_id_length` Use this field to override the Device IDs and User IDs minimum length. For more information, see Amplitude's docs for [Options](https://www.docs.developers.amplitude.com/analytics/apis/http-v2-api/#options).

#### Session Timeout `Integer`, _optional_

`session_timeout` Use this field to set the session inactivity timeout in milliseconds. Enter `1800000` (30 minutes) to match the [Amplitude Browser SDK default](https://amplitude.com/docs/sdks/analytics/browser/browser-sdk-2/identity-and-sessions). By default, the [session ID](https://amplitude.com/docs/apis/analytics/http-v2#event-array-keys) does not expire due to inactivity. Clear this field to restore that behavior.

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

##### Zaraz Random Number `string` _optional_

`zaraz_random` In Zaraz **Default Fields**, enter `{{ system.misc.random }}`. Use with `zaraz_timestamp_ms` for the [Zaraz identity workaround](#zaraz-identity-workaround).

##### Zaraz Timestamp (Milliseconds) `string` _optional_

`zaraz_timestamp_ms` In Zaraz **Default Fields**, enter `{{ system.misc.timestampMilliseconds }}`. The component excludes both [request fields](https://developers.cloudflare.com/zaraz/reference/context/) from Amplitude event properties.

##### User ID `string` _optional_

`user_id` Identifies a known user in [Amplitude HTTP V2](https://amplitude.com/docs/apis/analytics/http-v2#event-array-keys). For ecommerce events, the component uses the ID from the ecommerce payload when the top-level ID is missing.

---

## Ecommerce

Amplitude allows sending the following types of ecommerce properties: `price`, `quantity`, `currency`, `productId`, `revenue` and `revenueType`. You can see their definitions [here](https://www.docs.developers.amplitude.com/analytics/apis/http-v2-api/#keys-for-the-event-argument). In this implementation we do not use the `price` property.

This MC therefore, reports revenue for two types of Ecommerce events:

1. Order Completed
2. Order Refunded

For `Order Refunded`, you can supply the amount returned as a positive or negative number. The component sends [negative revenue to Amplitude](https://amplitude.com/docs/apis/analytics/http-v2#event-array-keys) and preserves zero. The original `total`, `value` and product prices stay unchanged.

You should use exactly these and send them as the `name` property for ecommerce to work. Together with each one, you can send the following properties:

1. `revenue`, `total` or `value` (the MC will first look for `revenue` and if not found, `total` and so on)
2. `products` - an array of products and their details

The `products` array is optional. When it is absent or empty, the component sends the event without deriving a product ID or quantity.

Other ecommerce events such as `Checkout Started` keep the amounts you supply in `event_properties`. The component only derives `revenue` from `total` or `value` for `Order Completed` and `Order Refunded`.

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

Will result in sending these Event Properties:

- `$currency`: `USD`
- `$price`: `25.0`
- `$productId`: `1111product,2222product`
- `$quantity`: `4`
- `$revenue`: `25.0`
- `$revenueType`: `Purchase`

---
