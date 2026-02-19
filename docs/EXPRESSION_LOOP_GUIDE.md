# Expression Loop Guide

## Overview

The EXPRESSION loop type allows you to dynamically calculate loop iterations using expressions that reference values extracted from the page.

## How It Works

1. **Define RPA Params**: Configure parameters with selectors and formatters
2. **Write Expression**: Use `{{paramName}}` syntax to reference params
3. **Extraction**: System finds elements, extracts HTML/text, applies formatting
4. **Evaluation**: Expression is evaluated with actual values
5. **Iteration**: Loop runs based on the result

---

## Configuration Structure

### RPA Params Schema

```typescript
{
  rpa_id: string,
  name: string,        // Variable name to use in expressions
  slug: string,        // Alternative variable name
  selector: string,    // XPath or CSS selector
  formatting?: string  // JavaScript function to format extracted value
}
```

### Loop Config Schema

```typescript
{
  loop_type: "EXPRESSION",
  from_id: string,
  to_id: string,
  loop_type_expression: string  // Expression like "{{total}}/100"
}
```

---

## Examples

### Example 1: Divide Total by 100

**Scenario**: Extract a total amount from the page and loop that many times divided by 100.

**Page HTML**:

```html
<span id="totalAmount">1,234</span>
```

**RPA Params**:

```json
[
  {
    "rpa_id": "uuid-here",
    "name": "total",
    "slug": "total",
    "selector": "xpath=//span[@id='totalAmount']",
    "formatting": "return parseFloat(value.replace(/,/g, ''))"
  }
]
```

**Loop Config**:

```json
{
  "loop_type": "EXPRESSION",
  "loop_type_expression": "{{total}}/100",
  "from_id": "step-uuid-1",
  "to_id": "step-uuid-2"
}
```

**Result**:

- Extracts "1,234" → formats to 1234 → evaluates `1234/100` = `12.34`
- Loops 12 times (floor of 12.34)

---

### Example 2: Add Two Numbers

**Page HTML**:

```html
<div class="amount">500</div>
<div class="tax">50</div>
```

**RPA Params**:

```json
[
  {
    "name": "amount",
    "slug": "amount",
    "selector": "xpath=//div[@class='amount']",
    "formatting": "return parseFloat(value)"
  },
  {
    "name": "tax",
    "slug": "tax",
    "selector": "xpath=//div[@class='tax']",
    "formatting": "return parseFloat(value)"
  }
]
```

**Expression**:

```json
{
  "loop_type_expression": "{{amount}} + {{tax}}"
}
```

**Result**: Loops 550 times

---

### Example 3: Complex Calculation

**Page HTML**:

```html
<table>
  <tr>
    <td>Items:</td>
    <td>25</td>
  </tr>
  <tr>
    <td>Batch Size:</td>
    <td>5</td>
  </tr>
</table>
```

**RPA Params**:

```json
[
  {
    "name": "items",
    "selector": "xpath=//table//tr[1]/td[2]",
    "formatting": "return parseInt(value)"
  },
  {
    "name": "batchSize",
    "selector": "xpath=//table//tr[2]/td[2]",
    "formatting": "return parseInt(value)"
  }
]
```

**Expression**:

```json
{
  "loop_type_expression": "Math.ceil({{items}} / {{batchSize}})"
}
```

**Result**: Loops 5 times (25 items / 5 per batch = 5 batches)

---

### Example 4: Extract Array Length

**Page HTML**:

```html
<ul id="accounts">
  <li>Account 1</li>
  <li>Account 2</li>
  <li>Account 3</li>
</ul>
```

**RPA Params**:

```json
[
  {
    "name": "accountCount",
    "selector": "xpath=//ul[@id='accounts']/li",
    "formatting": "return document.querySelectorAll('ul#accounts li').length"
  }
]
```

**Expression**:

```json
{
  "loop_type_expression": "{{accountCount}}"
}
```

**Result**: Loops 3 times

---

### Example 5: Percentage Calculation

**Page HTML**:

```html
<p>Progress: <span id="progress">75%</span></p>
```

**RPA Params**:

```json
[
  {
    "name": "progress",
    "selector": "xpath=//span[@id='progress']",
    "formatting": "return parseFloat(value.replace('%', ''))"
  }
]
```

**Expression**:

```json
{
  "loop_type_expression": "{{progress}} / 10"
}
```

**Result**: Loops 7 times (75 / 10 = 7.5, floored to 7)

---

## Formatting Function Examples

### Remove Commas and Parse Number

```javascript
"formatting": "return parseFloat(value.replace(/,/g, ''))"
```

### Extract Number from Text

```javascript
"formatting": "return parseInt(value.match(/\\d+/)[0])"
```

### Split and Get Part

```javascript
"formatting": "return value.split(':')[1].trim()"
```

### Convert Currency to Number

```javascript
"formatting": "return parseFloat(value.replace(/[$,]/g, ''))"
```

### Get Array from Multiple Elements

```javascript
"formatting": "return Array.from(document.querySelectorAll('.item')).length"
```

### Complex JSON Parsing

```javascript
"formatting": "const data = JSON.parse(value); return data.items.length"
```

---

## Supported Expression Operations

- **Arithmetic**: `+`, `-`, `*`, `/`, `%`, `**`
- **Comparison**: `>`, `<`, `>=`, `<=`, `==`, `===`
- **Logical**: `&&`, `||`, `!`
- **Math Functions**: `Math.ceil()`, `Math.floor()`, `Math.round()`, etc.
- **Ternary**: `{{value}} > 100 ? 10 : 5`

---

## Loop Behavior Based on Result Type

### Number Result

```javascript
"loop_type_expression": "{{total}}/100"  // Result: 12.5
```

→ Loops 12 times (indices: 0, 1, 2, ..., 11)

### Array Result

```javascript
"loop_type_expression": "[1, 2, 3, 5, 8]"
```

→ Loops 5 times with values: 1, 2, 3, 5, 8

### Single Value Result

```javascript
"loop_type_expression": "'some_value'"
```

→ Loops 1 time with value: "some_value"

---

## Error Handling

### Missing Parameter

```
Error: Parameter "total" not found in rpa_params. Available params: amount, tax
```

### Selector Not Found

```
Error: Element not found for param "total" with selector: //span[@id='totalAmount']
```

### Formatting Failure

```
Error: Formatting failed for param "total": Cannot read property 'replace' of undefined
```

### Expression Evaluation Error

```
Error: Failed to evaluate expression "{{total}}/0": Division by zero
```

---

## Best Practices

1. **Always provide formatting**: Parse strings to numbers to avoid concatenation

   ```javascript
   // BAD: "{{a}} + {{b}}" with strings → "10" + "20" = "1020"
   // GOOD: parseFloat(value) → 10 + 20 = 30
   ```

2. **Handle null/empty values**:

   ```javascript
   "formatting": "return value ? parseFloat(value) : 0"
   ```

3. **Use descriptive param names**:

   ```javascript
   // BAD: "p1", "p2"
   // GOOD: "totalAmount", "itemCount"
   ```

4. **Test formatting functions** separately before using in expressions

5. **Add validation** in formatting:
   ```javascript
   "formatting": "const num = parseFloat(value); return isNaN(num) ? 0 : num"
   ```

---

## Complete Working Example

```json
{
  "rpa": {
    "ID": "uuid",
    "Name": "Dynamic Loop Example",
    "start_url": "https://example.com",
    "navigation": [
      {
        "ID": "step1",
        "Name": "Loop Accounts",
        "action": "LOOP",
        "loop_config": {
          "loop_type": "EXPRESSION",
          "loop_type_expression": "{{totalAccounts}}/10",
          "from_id": "step2",
          "to_id": "step3"
        }
      },
      {
        "ID": "step2",
        "Name": "Click Account",
        "action": "CLICK",
        "selector": "//a[@class='account-link']"
      },
      {
        "ID": "step3",
        "Name": "Download Statement",
        "action": "SCRAPE",
        "scrape_type": "DOWNLOAD"
      }
    ]
  },
  "rpa_params": [
    {
      "rpa_id": "uuid",
      "name": "totalAccounts",
      "slug": "total_accounts",
      "selector": "xpath=//div[@id='account-count']",
      "formatting": "return parseInt(value.replace(/[^0-9]/g, ''))"
    }
  ]
}
```

---

## Debugging Tips

1. **Check logs** for extracted values:

   ```
   {"level":"info","message":"Variable extracted","variable":"total","value":1234,"type":"number"}
   ```

2. **Verify formatting** is correct:

   ```
   {"level":"info","message":"Applied formatting","param":"total","rawValue":"1,234","formattedValue":1234}
   ```

3. **Inspect expression evaluation**:

   ```
   {"level":"info","message":"Expression evaluated","expression":"{{total}}/100","result":12.34}
   ```

4. **Test selectors** in browser DevTools console first

5. **Use simple expressions** first, then add complexity

---

## Limitations

1. Expression is evaluated in Node.js context, not browser
2. Cannot access DOM directly in expression (use formatting for that)
3. All variables must be defined in rpa_params
4. Formatting function has access to `value` only (the extracted HTML/text)
5. Loop iterations are determined once at start (not re-evaluated per iteration)
