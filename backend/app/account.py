"""Create a local account. Passwords are read interactively."""

import argparse
from getpass import getpass

from sqlalchemy import select
from sqlalchemy.orm import Session

from .auth import hasher
from .db import Base, User, engine


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("name")
    parser.add_argument("email")
    parser.add_argument(
        "--manager", help="Email of an existing manager. If omitted, creates a manager."
    )
    args = parser.parse_args()
    Base.metadata.create_all(engine)
    with Session(engine) as db:
        email = args.email.strip().lower()
        if (
            "@" not in email
            or len(email) > 200
            or db.scalar(select(User).filter_by(email=email))
        ):
            parser.error("Use a unique, valid email.")
        manager_id = None
        if args.manager:
            manager_id = db.scalar(
                select(User.id).filter_by(
                    role="manager", email=args.manager.strip().lower()
                )
            )
            if not manager_id:
                parser.error("No such manager.")
        password = getpass("Password (12 to 256 characters) ")
        if not 12 <= len(password) <= 256 or password != getpass("Repeat password "):
            parser.error("Password mismatch or incorrect length.")
        db.add(
            User(
                name=args.name,
                email=email,
                manager_id=manager_id,
                password=hasher.hash(password),
                role="employee" if manager_id else "manager",
            )
        )
        db.commit()
        print("Created", email)


if __name__ == "__main__":
    main()
