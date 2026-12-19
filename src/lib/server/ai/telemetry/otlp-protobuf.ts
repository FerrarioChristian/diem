import type { OtlpKeyValue, OtlpSpan, OtlpTracePayload } from './otel.sink.js';

/**
 * Minimal, zero-dependency protobuf encoder for OTLP `ExportTraceServiceRequest`
 * (`opentelemetry/proto/collector/trace/v1/trace_service.proto`).
 *
 * Required by collectors such as Arize Phoenix >= 23, which accept `application/x-protobuf`
 * on `/v1/traces` and reject `application/json` with HTTP 415.
 */

const textEncoder = new TextEncoder();

class ProtoWriter {
	private chunks: Uint8Array[] = [];

	private writeByte(byte: number): void {
		this.chunks.push(new Uint8Array([byte & 0xff]));
	}

	writeVarint(value: bigint | number): void {
		let v =
			typeof value === 'bigint'
				? BigInt.asUintN(64, value)
				: BigInt.asUintN(64, BigInt(Math.trunc(value)));
		while (v >= 0x80n) {
			this.writeByte(Number((v & 0x7fn) | 0x80n));
			v >>= 7n;
		}
		this.writeByte(Number(v));
	}

	writeTag(fieldNumber: number, wireType: number): void {
		this.writeVarint((fieldNumber << 3) | wireType);
	}

	writeBytes(fieldNumber: number, bytes: Uint8Array): void {
		this.writeTag(fieldNumber, 2); // length-delimited
		this.writeVarint(bytes.length);
		if (bytes.length > 0) this.chunks.push(bytes);
	}

	writeString(fieldNumber: number, value: string): void {
		if (!value) return;
		this.writeBytes(fieldNumber, textEncoder.encode(value));
	}

	writeVarintField(fieldNumber: number, value: bigint | number): void {
		this.writeTag(fieldNumber, 0); // varint
		this.writeVarint(value);
	}

	writeFixed64(fieldNumber: number, value: bigint): void {
		this.writeTag(fieldNumber, 1); // 64-bit
		const buf = new Uint8Array(8);
		new DataView(buf.buffer).setBigUint64(0, BigInt.asUintN(64, value), true);
		this.chunks.push(buf);
	}

	writeDouble(fieldNumber: number, value: number): void {
		this.writeTag(fieldNumber, 1); // 64-bit
		const buf = new Uint8Array(8);
		new DataView(buf.buffer).setFloat64(0, value, true);
		this.chunks.push(buf);
	}

	writeMessage(fieldNumber: number, encodeFn: (w: ProtoWriter) => void): void {
		const nested = new ProtoWriter();
		encodeFn(nested);
		this.writeBytes(fieldNumber, nested.finish());
	}

	finish(): Uint8Array {
		let total = 0;
		for (const c of this.chunks) total += c.length;
		const out = new Uint8Array(total);
		let offset = 0;
		for (const c of this.chunks) {
			out.set(c, offset);
			offset += c.length;
		}
		return out;
	}
}

function hexToBytes(hex: string): Uint8Array {
	const clean = hex.length % 2 === 0 ? hex : `0${hex}`;
	const out = new Uint8Array(clean.length / 2);
	for (let i = 0; i < out.length; i++) {
		out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
	}
	return out;
}

function encodeKeyValue(w: ProtoWriter, kv: OtlpKeyValue): void {
	w.writeString(1, kv.key);
	w.writeMessage(2, (vw) => {
		if ('stringValue' in kv.value) {
			vw.writeBytes(1, textEncoder.encode(kv.value.stringValue));
		} else if ('boolValue' in kv.value) {
			vw.writeVarintField(2, kv.value.boolValue ? 1 : 0);
		} else if ('intValue' in kv.value) {
			vw.writeVarintField(3, BigInt(kv.value.intValue));
		} else if ('doubleValue' in kv.value) {
			vw.writeDouble(4, kv.value.doubleValue);
		}
	});
}

function encodeSpan(w: ProtoWriter, span: OtlpSpan): void {
	w.writeBytes(1, hexToBytes(span.traceId));
	w.writeBytes(2, hexToBytes(span.spanId));
	if (span.parentSpanId) {
		w.writeBytes(4, hexToBytes(span.parentSpanId));
	}
	w.writeString(5, span.name);
	w.writeVarintField(6, span.kind);
	w.writeFixed64(7, BigInt(span.startTimeUnixNano));
	w.writeFixed64(8, BigInt(span.endTimeUnixNano));
	for (const attr of span.attributes) {
		w.writeMessage(9, (aw) => encodeKeyValue(aw, attr));
	}
	w.writeMessage(15, (sw) => {
		if (span.status.message) {
			sw.writeString(2, span.status.message);
		}
		sw.writeVarintField(3, span.status.code);
	});
}

/**
 * Serializes an `OtlpTracePayload` into binary `application/x-protobuf` bytes
 * for OTLP/HTTP trace ingestion.
 */
export function encodeOtlpTracePayload(payload: OtlpTracePayload): Uint8Array {
	const root = new ProtoWriter();
	for (const rs of payload.resourceSpans) {
		root.writeMessage(1, (rsw) => {
			rsw.writeMessage(1, (rw) => {
				for (const attr of rs.resource.attributes) {
					rw.writeMessage(1, (aw) => encodeKeyValue(aw, attr));
				}
			});
			for (const ss of rs.scopeSpans) {
				rsw.writeMessage(2, (ssw) => {
					ssw.writeMessage(1, (scw) => {
						scw.writeString(1, ss.scope.name);
						scw.writeString(2, ss.scope.version);
					});
					for (const span of ss.spans) {
						ssw.writeMessage(2, (spw) => encodeSpan(spw, span));
					}
				});
			}
		});
	}
	return root.finish();
}
