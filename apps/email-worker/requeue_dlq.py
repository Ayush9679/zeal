import argparse

from tasks.dlq import requeue_corrected

parser = argparse.ArgumentParser(description="Requeue a corrected ZEAL email outbox/DLQ item")
parser.add_argument("outbox_id")
parser.add_argument("--recipient", help="Corrected student email address")
args = parser.parse_args()
if requeue_corrected(args.outbox_id, args.recipient):
    print("Outbox item requeued")
else:
    raise SystemExit("Outbox item was not found or is not eligible for manual requeue")
