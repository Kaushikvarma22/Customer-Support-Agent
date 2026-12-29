"""Fill the database with made-up shop data. Running it again resets the data.

    python -m scripts.seed
"""
import random
from datetime import date, timedelta

from app.db import connect, create_tables

CUSTOMERS = [
    (1, "Asha Rao", "asha@example.com"),
    (2, "Vikram Shah", "vikram@example.com"),
    (3, "Meera Iyer", "meera@example.com"),
    (4, "Rahul Nair", "rahul@example.com"),
    (5, "Fatima Khan", "fatima@example.com"),
    (6, "Daniel Joseph", "daniel@example.com"),
]

# (id, customer, item, amount, status, ordered days ago, delivered days ago, final sale)
ORDERS = [
    (1001, 1, "Wireless headphones", 2499, "delivered", 10, 5, False),
    (1002, 1, "Running shoes", 3999, "delivered", 70, 60, False),
    (1003, 1, "Clearance jacket", 1499, "delivered", 9, 4, True),
    (1004, 2, "Coffee maker", 5499, "shipped", 3, None, False),
    (1005, 2, "Desk lamp", 899, "processing", 1, None, False),
    (1006, 2, "Backpack", 1999, "delivered", 40, 30, False),
    (1007, 3, "Smart watch", 8999, "delivered", 39, 31, False),
    (1008, 3, "Water bottle", 499, "delivered", 6, 2, False),
    (1009, 4, "Bluetooth speaker", 3499, "delivered", 35, 30, False),  # last allowed day
    (1010, 4, "Laptop stand", 1199, "delivered", 4, 0, False),         # delivered today
    (1011, 4, "Gaming keyboard", 4599, "shipped", 4, None, False),
    (1012, 4, "Office chair", 12999, "delivered", 20, 14, False),      # refund pending
    (1013, 5, "Air fryer", 6999, "delivered", 25, 18, False),          # refund approved
    (1014, 5, "Sunglasses", 1299, "delivered", 15, 10, False),         # refund rejected
    (1015, 5, "Notebook set", 349, "processing", 0, None, False),
    (1016, 5, "Winter boots", 2999, "delivered", 50, 45, True),        # final sale and late
    (1017, 6, "Tablet", 18999, "delivered", 8, 3, False),
    (1018, 6, "Phone case", 299, "delivered", 33, 29, False),          # one day left
    (1019, 6, "Blender", 2199, "processing", 2, None, True),

    # Asha: fitness and outdoors
    (1020, 1, "Yoga mat", 799, "delivered", 12, 8, False),
    (1021, 1, "Fitness band", 2799, "delivered", 27, 22, False),
    (1022, 1, "Gym duffel bag", 1599, "delivered", 95, 90, False),
    (1023, 1, "Sports socks (pack of 6)", 449, "delivered", 18, 13, True),
    (1024, 1, "Resistance bands", 649, "shipped", 2, None, False),
    (1025, 1, "Foam roller", 899, "processing", 0, None, False),

    # Vikram: home office
    (1026, 2, "Coffee beans 1 kg", 1150, "delivered", 9, 5, False),
    (1027, 2, "Monitor stand", 1799, "delivered", 24, 19, False),
    (1028, 2, "Wireless mouse", 999, "delivered", 130, 124, False),
    (1029, 2, "Desk organiser", 549, "delivered", 16, 11, True),
    (1030, 2, "Webcam", 3299, "shipped", 3, None, False),
    (1031, 2, "Extension board", 699, "delivered", 36, 32, False),

    # Meera: everyday accessories
    (1032, 3, "Watch strap", 599, "delivered", 14, 9, False),
    (1033, 3, "Lunch box", 749, "delivered", 30, 26, False),
    (1034, 3, "Umbrella", 499, "delivered", 80, 74, False),
    (1035, 3, "Tote bag", 899, "delivered", 7, 3, True),
    (1036, 3, "Wireless earbuds", 3499, "shipped", 2, None, False),
    (1037, 3, "Scented candle set", 649, "processing", 1, None, False),

    # Rahul: gadgets
    (1038, 4, "USB-C hub", 2199, "delivered", 21, 16, False),
    (1039, 4, "Gaming mouse", 1899, "delivered", 55, 49, False),
    (1040, 4, "External SSD 1 TB", 7499, "delivered", 11, 6, False),
    (1041, 4, "HDMI cable", 299, "delivered", 40, 35, False),
    (1042, 4, "Power bank", 1499, "delivered", 5, 1, False),
    (1043, 4, "Monitor 27 inch", 15999, "processing", 1, None, False),

    # Fatima: kitchen and home
    (1044, 5, "Non-stick pan set", 2599, "delivered", 13, 7, False),
    (1045, 5, "Electric kettle", 1299, "delivered", 28, 23, False),
    (1046, 5, "Bedsheet set", 1899, "delivered", 65, 58, False),
    (1047, 5, "Wall clock", 849, "delivered", 19, 15, True),
    (1048, 5, "Spice rack", 999, "shipped", 3, None, False),
    (1049, 5, "Vacuum cleaner", 8499, "delivered", 10, 4, False),

    # Daniel: family and study
    (1050, 6, "Study table", 5999, "delivered", 26, 20, False),
    (1051, 6, "Story book box set", 1199, "delivered", 17, 12, False),
    (1052, 6, "Building blocks", 1699, "delivered", 100, 93, False),
    (1053, 6, "Kids backpack", 899, "delivered", 8, 4, True),
    (1054, 6, "Tablet stylus", 2499, "shipped", 2, None, False),
    (1055, 6, "Board game", 1099, "processing", 0, None, False),
]

# (order, reason, status): requests that already exist, for testing each state
REFUND_REQUESTS = [
    (1012, "One wheel is broken", "pending"),
    (1013, "Does not heat", "approved"),
    (1014, "I changed my mind", "rejected"),
]

POLICIES = [
    ("shipping", "Orders ship within 2 working days and usually arrive in 3 to 7 days."),
    ("returns", "Delivered items can be returned within 30 days of delivery. "
                "Final sale items cannot be returned."),
    ("refunds", "A refund can be requested for a delivered order within 30 days of delivery, "
                "at most twice per order: if it is rejected, one more request is allowed. "
                "Final sale items are not refundable. A staff member approves or rejects every request. Approved refunds take 5 to 7 working days."),
    ("cancellation", "Orders can be cancelled only while they are still processing. "
                     "Please contact staff to cancel."),
]


# More shoppers. Their order statuses and dates are generated below.
MORE_CUSTOMERS = {
    (7, "Priya Menon", "priya@example.com"): [
        ("Saree", 3299), ("Jhumka earrings", 799), ("Handbag", 2499), ("Perfume", 1899),
        ("Sandals", 1299), ("Hair dryer", 1599), ("Face serum", 699), ("Kurta set", 2199),
        ("Jewellery box", 549)],
    (8, "Arjun Reddy", "arjun@example.com"): [
        ("Cricket bat", 2999), ("Cricket ball (pack of 3)", 599), ("Football", 899),
        ("Badminton racket", 1799), ("Dumbbell set", 3499), ("Cycling helmet", 1499),
        ("Track pants", 999), ("Protein shaker", 349), ("Sports shoes", 4299)],
    (9, "Sneha Kulkarni", "sneha@example.com"): [
        ("Watercolour set", 899), ("Sketchbook", 399), ("Canvas (pack of 5)", 749),
        ("Brush set", 499), ("Table easel", 1299), ("Calligraphy pens", 649),
        ("Craft paper", 249), ("Ring light", 1699), ("Novel box set", 1399)],
    (10, "Imran Sheikh", "imran@example.com"): [
        ("Smartphone", 21999), ("Phone cover", 399), ("Screen protector", 249),
        ("Fast charger", 1199), ("Neckband earphones", 1499), ("Laptop bag", 1899),
        ("Trimmer", 1799), ("Wallet", 899), ("Formal shirt", 1599)],
    (11, "Lakshmi Pillai", "lakshmi@example.com"): [
        ("Mixer grinder", 4999), ("Pressure cooker", 2799), ("Steel lunch set", 1299),
        ("Water purifier", 12499), ("Curtains", 1799), ("Door mat", 349),
        ("Table fan", 2299), ("Iron box", 1099), ("Storage containers", 899)],
    (12, "George Mathew", "george@example.com"): [
        ("Camping tent", 5499), ("Sleeping bag", 2199), ("Trekking backpack", 3899),
        ("Torch", 599), ("Thermos flask", 999), ("Binoculars", 2999),
        ("Rain jacket", 1899), ("Hiking boots", 4599), ("First aid kit", 699)],
}


def generate_orders(first_number=1056):
    """Make orders for MORE_CUSTOMERS. A fixed seed gives the same data every time."""
    pick = random.Random(2026)
    orders = []
    for (customer_id, _, _), items in MORE_CUSTOMERS.items():
        for item, price in items:
            status = pick.choices(["delivered", "shipped", "processing"], weights=[7, 2, 1])[0]
            delivered = pick.randint(0, 60) if status == "delivered" else None
            if status == "delivered":
                ordered = delivered + pick.randint(3, 7)
            else:
                ordered = pick.randint(2, 4) if status == "shipped" else pick.randint(0, 1)
            orders.append((first_number + len(orders), customer_id, item, price, status,
                           ordered, delivered, pick.random() < 0.1))
    return orders


generated = generate_orders()
CUSTOMERS += list(MORE_CUSTOMERS)
ORDERS += generated

# A few more requests, on generated orders that pass the rules.
eligible = [o[0] for o in generated if o[4] == "delivered" and o[6] <= 30 and not o[7]]
REFUND_REQUESTS += [
    (order, reason, status)
    for order, (reason, status) in zip(eligible[::5], [
        ("Arrived damaged", "pending"), ("Wrong size", "approved"),
        ("Stopped working", "pending"), ("Changed my mind", "rejected"),
    ])
]


def main() -> None:
    today = date.today()

    def days_ago(n):
        return None if n is None else today - timedelta(days=n)

    # One transaction: either everything is saved or nothing is.
    with connect() as conn:
        conn.execute("DROP VIEW IF EXISTS latest_refunds")
        conn.execute("DROP TABLE IF EXISTS action_log, refund_requests, orders, policies, customers, "
                     "chat_messages")
        create_tables(conn)
        with conn.cursor() as cur:
            cur.executemany("INSERT INTO customers VALUES (%s, %s, %s)", CUSTOMERS)
            cur.executemany(
                "INSERT INTO orders VALUES (%s, %s, %s, %s, %s, %s, %s, %s)",
                [(i, c, item, amt, status, days_ago(o), days_ago(d), final)
                 for i, c, item, amt, status, o, d, final in ORDERS],
            )
            cur.executemany("INSERT INTO policies VALUES (%s, %s)", POLICIES)
            cur.executemany(
                "INSERT INTO refund_requests (order_id, reason, status, decided_at) "
                "VALUES (%s, %s, %s, CASE WHEN %s THEN now() END)",
                [(order, reason, status, status != "pending")
                 for order, reason, status in REFUND_REQUESTS],
            )

        for table in ("customers", "orders", "policies", "refund_requests", "action_log"):
            count = conn.execute(f"SELECT count(*) AS n FROM {table}").fetchone()["n"]
            print(f"OK  {table}: {count} rows")


if __name__ == "__main__":
    main()
